import { httpRouter } from "convex/server";
import type { z } from "zod";
import { components, internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { answer } from "./gateway";
import {
  answersBody,
  chatBody,
  claimBody,
  evaluationBody,
  examplesBody,
  failBody,
  finishBody,
  overrideBody,
  progressBody,
  sentryEventBody,
  traceBody,
  uploadBody,
} from "./lib/contracts";
import { sha256, verifyHmac } from "./lib/crypto";
import { reason } from "./lib/partners";
import { callback, refresh, signIn, signOut, signUp } from "./session";

const http = httpRouter();
const MAX_BYTES = 128 * 1024;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function read<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<{ hash: string; body: z.infer<S> } | Response> {
  const token = /^Bearer (rt_[0-9a-f]{48})$/.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token) return json(401, { error: "Send your Retort key as a Bearer token." });
  const raw = await req.text();
  if (raw.length > MAX_BYTES) return json(413, { error: "Body is over 128 KB." });
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return json(400, { error: "Body is not valid JSON." });
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    return json(400, {
      error: "Body does not match the contract.",
      issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return { hash: await sha256(token), body: result.data };
}

// Requests that land together update the same counters, and Convex gives up on
// one after a few conflicts. Every write here is safe to repeat, so try again,
// spread out, before asking the sender to.
async function settle<T>(write: () => Promise<T>): Promise<T | "busy"> {
  for (let wait = 100; wait <= 3_200; wait *= 2) {
    try {
      return await write();
    } catch (error) {
      if (!String(error).includes("changed while this mutation was being run")) throw error;
      await new Promise((done) => setTimeout(done, wait * (0.5 + Math.random())));
    }
  }
  return "busy";
}

const RESULT = {
  ok: () => json(200, { ok: true }),
  created: () => json(201, { status: "created" }),
  duplicate: () => json(200, { status: "duplicate" }),
  empty: () => new Response(null, { status: 204 }),
  unauthorized: () => json(401, { error: "This key is unknown or revoked." }),
  forbidden: () => json(403, { error: "Wrong kind of key. Apps and trainers each need their own." }),
  limited: () => json(429, { error: "Too many requests. Wait a minute." }),
  busy: () => json(503, { error: "Busy. Send this again in a moment." }),
  stopped: () => json(410, { error: "This run was cancelled or given to another trainer." }),
  missing: () => json(404, { error: "Nothing in this workspace has that id." }),
  unserved: () => json(409, { error: "No model can answer for this workflow yet. Keep calling your own model and send the answers to /v1/traces." }),
  locked: () => json(409, { error: "This record is already part of a dataset or release." }),
};

http.route({
  path: "/v1/traces",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, traceBody);
    if (input instanceof Response) return input;
    return RESULT[
      await settle(() => ctx.runMutation(internal.ingest.recordTrace, { keyHash: input.hash, trace: input.body }))
    ]();
  }),
});

http.route({
  path: "/v1/overrides",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, overrideBody);
    if (input instanceof Response) return input;
    return RESULT[
      await settle(() => ctx.runMutation(internal.ingest.recordOverride, { keyHash: input.hash, ...input.body }))
    ]();
  }),
});

http.route({
  path: "/v1/evaluations",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, evaluationBody);
    if (input instanceof Response) return input;
    return RESULT[
      await settle(() => ctx.runMutation(internal.ingest.recordEvaluation, { keyHash: input.hash, ...input.body }))
    ]();
  }),
});

// Answers in OpenAI's format, so an app only changes its address, key and model
// name. The id in the reply is the trace, which /v1/overrides takes.
http.route({
  path: "/v1/chat/completions",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, chatBody);
    if (input instanceof Response) return input;
    const to = await settle(() =>
      ctx.runMutation(internal.gateway.route, { keyHash: input.hash, workflow: input.body.model }),
    );
    if (typeof to === "string") return RESULT[to]();
    try {
      const { id, route, model, fellBack, text, tokensIn, tokensOut } = await answer(ctx, to, input.body);
      return new Response(
        JSON.stringify({
          id,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1_000),
          model,
          choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
          usage: { prompt_tokens: tokensIn, completion_tokens: tokensOut, total_tokens: tokensIn + tokensOut },
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json", "X-Retort-Route": route, "X-Retort-Fallback": String(fellBack) },
        },
      );
    } catch (error) {
      return json(502, { error: reason(error) });
    }
  }),
});

// The trainer asks for work, reads its examples, reports in and finishes.
http.route({
  path: "/v1/jobs/claim",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, claimBody);
    if (input instanceof Response) return input;
    const job = await settle(() => ctx.runMutation(internal.jobs.claim, { keyHash: input.hash }));
    return typeof job === "string" ? RESULT[job]() : json(200, job);
  }),
});

http.route({
  path: "/v1/jobs/examples",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, examplesBody);
    if (input instanceof Response) return input;
    const page = await ctx.runQuery(internal.jobs.examples, { keyHash: input.hash, ...input.body });
    return typeof page === "string" ? RESULT[page]() : json(200, page);
  }),
});

http.route({
  path: "/v1/jobs/progress",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, progressBody);
    if (input instanceof Response) return input;
    return RESULT[await settle(() => ctx.runMutation(internal.jobs.progress, { keyHash: input.hash, ...input.body }))]();
  }),
});

http.route({
  path: "/v1/jobs/answers",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, answersBody);
    if (input instanceof Response) return input;
    return RESULT[await settle(() => ctx.runMutation(internal.jobs.answers, { keyHash: input.hash, ...input.body }))]();
  }),
});

http.route({
  path: "/v1/jobs/upload",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, uploadBody);
    if (input instanceof Response) return input;
    const upload = await settle(() => ctx.runMutation(internal.jobs.uploadUrl, { keyHash: input.hash, ...input.body }));
    return typeof upload === "string" ? RESULT[upload]() : json(200, upload);
  }),
});

http.route({
  path: "/v1/jobs/finish",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, finishBody);
    if (input instanceof Response) return input;
    return RESULT[await settle(() => ctx.runMutation(internal.jobs.finish, { keyHash: input.hash, ...input.body }))]();
  }),
});

http.route({
  path: "/v1/jobs/fail",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const input = await read(req, failBody);
    if (input instanceof Response) return input;
    return RESULT[await settle(() => ctx.runMutation(internal.jobs.fail, { keyHash: input.hash, ...input.body }))]();
  }),
});

// Sentry signs the raw body with the integration's client secret. The workspace
// comes from deployment config, never from the payload.
http.route({
  path: "/webhooks/sentry",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const secret = process.env.SENTRY_CLIENT_SECRET;
    const workspaceSlug = process.env.SENTRY_WORKSPACE_SLUG;
    if (!secret || !workspaceSlug) return json(503, { error: "Sentry is not configured." });
    const raw = await req.text();
    if (!(await verifyHmac(secret, raw, req.headers.get("sentry-hook-signature") ?? ""))) {
      return json(401, { error: "Bad signature." });
    }
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      return json(400, { error: "Body is not valid JSON." });
    }
    const event = sentryEventBody.safeParse(payload);
    if (!event.success) return json(202, { matched: false });
    const { title, tags } = event.data.data.event;
    const externalId = tags.find(([key]) => key === "retort.trace_id")?.[1];
    if (!externalId) return json(202, { matched: false });
    const matched = await ctx.runMutation(internal.ingest.recordSentryError, {
      workspaceSlug,
      externalId,
      title,
    });
    return json(202, { matched });
  }),
});

http.route({ path: "/sign-in", method: "GET", handler: signIn });
http.route({ path: "/sign-up", method: "GET", handler: signUp });
http.route({ path: "/callback", method: "GET", handler: callback });
http.route({ path: "/session", method: "POST", handler: refresh });
http.route({ path: "/session/end", method: "POST", handler: signOut });

// The website. Next.js writes the page /app/runs as /app/runs.html, which the
// component's own route does not look for. The exact routes above win over this.
http.route({
  pathPrefix: "/",
  method: "GET",
  handler: httpAction(async (ctx, req) => {
    let path: string;
    try {
      path = decodeURIComponent(new URL(req.url).pathname);
    } catch {
      return json(400, { error: "Bad address." });
    }
    const find = (file: string) =>
      ctx.runQuery(components.staticHosting.lib.resolveAssetForHttp, { path: file, spaFallback: false });

    if (path === "/") path = "/index.html";
    else if (!/\.[^/]+$/.test(path)) path = `${path.replace(/\/$/, "")}.html`;
    const page = await find(path);
    const file = page ?? (await find("/404.html"));
    if (!file?.storageUrl) return json(404, { error: "Not found." });
    // Storage can send part of a file, which browsers need to play and skip through a video.
    if (page && path.endsWith(".mp4")) {
      return new Response(null, { status: 302, headers: { Location: file.storageUrl, "Cache-Control": "no-cache" } });
    }

    const headers: Record<string, string> = {
      "Content-Type": file.contentType,
      // Next.js names these files after their contents, so they never change.
      "Cache-Control": path.startsWith("/_next/static/") && page ? "public, max-age=31536000, immutable" : "no-cache",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
    };
    if (file.etag) headers.ETag = file.etag;
    if (page && file.etag && req.headers.get("If-None-Match") === file.etag) {
      return new Response(null, { status: 304, headers });
    }
    const stored = await fetch(file.storageUrl);
    if (!stored.ok) return json(502, { error: "This page could not be read. Try again." });
    return new Response(stored.body, { status: page ? 200 : 404, headers });
  }),
});

export default http;
