import { ConvexError, v } from "convex/values";
import { z } from "zod";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, mutation, query, type ActionCtx } from "./_generated/server";
import { insertTrace } from "./ingest";
import { audit, getOwned, requireActor } from "./lib/access";
import { chat, type Message } from "./lib/hedra";
import { callPartner, featureState, PartnerError, reason, requireFeature, spend } from "./lib/partners";
import { callersKey, openKey } from "./lib/vault";
import { noteModel } from "./sources";

// A phone call becomes a trace. AssemblyAI writes it down and removes names,
// numbers and addresses first, so Retort never stores the words it left out.
// The recording and AssemblyAI's copy are both deleted once the text is here.

const API = "https://api.assemblyai.com/v2";
// An action has 64 MB of memory, and the whole recording passes through it.
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_TEXT = 32_000;
const GIVE_UP_AFTER = 30 * 60_000;
export const NO_MODEL = "no model";

// Who someone is and how to reach or pay as them. What happened stays readable:
// dates, amounts and injuries are what a claim is about.
const REMOVE = [
  "person_name",
  "email_address",
  "phone_number",
  "location_address",
  "date_of_birth",
  "credit_card_number",
  "credit_card_cvv",
  "credit_card_expiration",
  "banking_information",
  "account_number",
  "us_social_security_number",
  "drivers_license",
  "passport_number",
  "healthcare_number",
  "password",
];

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "viewer");
    const calls = await ctx.db
      .query("calls")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspace._id))
      .order("desc")
      .take(5);
    return {
      state: featureState(workspace, "calls"),
      calls: calls.map(({ _id, name, status, traceId, error }) => ({ _id, name, status, traceId, error })),
    };
  },
});

export const uploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "reviewer");
    requireFeature(workspace, "calls");
    return await ctx.storage.generateUploadUrl();
  },
});

// Returns what is wrong with the file instead of throwing, because a throw would
// also undo deleting it.
export const add = mutation({
  args: { file: v.id("_storage"), workflowId: v.id("workflows"), name: v.string(), browser: v.optional(v.string()) },
  handler: async (ctx, { file, workflowId, name, browser }): Promise<string | null> => {
    const actor = await requireActor(ctx, "reviewer");
    const workflow = await getOwned(ctx, actor, workflowId);
    const info = await ctx.db.system.get(file);
    if (!info) throw new ConvexError("The recording did not arrive. Try again.");
    const wrong = !/^(audio|video)\//.test(info.contentType ?? "")
      ? "That is not a recording. Use a file such as MP3, WAV or M4A."
      : info.size > MAX_BYTES
        ? "Keep the recording under 20 MB."
        : null;
    if (wrong) {
      await ctx.storage.delete(file);
      return wrong;
    }
    await spend(ctx, actor.workspace, "calls");
    const payer = await callersKey(ctx, actor.workspace, browser);
    const id = await ctx.db.insert("calls", {
      workspaceId: actor.workspace._id,
      workflowId,
      name: name.trim().slice(0, 80) || "Untitled call",
      status: "working",
      partnerKey: payer?._id,
      createdBy: actor.name,
      createdAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.calls.send, { id, file });
    await ctx.scheduler.runAfter(45 * 60_000, internal.calls.fail, { id, error: "It did not finish. Add it again." });
    // The file's name can hold a customer's name, so the log only names the workflow.
    await audit(ctx, actor.workspace._id, actor.name, "call.add", workflow.slug);
    return null;
  },
});

const assembly = async (path: string, init: RequestInit = {}, timeout?: number) => {
  const response = await callPartner(
    "AssemblyAI",
    `${API}${path}`,
    { ...init, headers: { Authorization: process.env.ASSEMBLYAI_API_KEY ?? "", ...init.headers } },
    { timeout },
  );
  return (await response.json()) as unknown;
};

export const send = internalAction({
  args: { id: v.id("calls"), file: v.id("_storage") },
  handler: async (ctx, { id, file }) => {
    try {
      const recording = await ctx.storage.get(file);
      if (!recording) throw new PartnerError("The recording is gone. Add it again.");
      const { upload_url } = z
        .object({ upload_url: z.string() })
        .parse(
          await assembly(
            "/upload",
            { method: "POST", body: recording, headers: { "Content-Type": "application/octet-stream" } },
            300_000,
          ),
        );
      const { id: transcript } = z.object({ id: z.string() }).parse(
        await assembly("/transcript", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audio_url: upload_url,
            speech_models: ["assemblyai-stt-3-7", "universal-2"],
            language_detection: true,
            speaker_labels: true,
            redact_pii: true,
            redact_pii_sub: "entity_name",
            redact_pii_policies: REMOVE,
          }),
        }),
      );
      await ctx.scheduler.runAfter(4_000, internal.calls.collect, { id, transcript, since: Date.now() });
    } catch (error) {
      await ctx.runMutation(internal.calls.fail, { id, error: reason(error) });
    } finally {
      await ctx.storage.delete(file);
    }
  },
});

const transcriptBody = z.object({
  status: z.enum(["queued", "processing", "completed", "error"]),
  text: z.string().nullish(),
  error: z.string().nullish(),
  utterances: z.array(z.object({ speaker: z.string(), text: z.string() })).nullish(),
});

export function writeDown({ text, utterances }: z.infer<typeof transcriptBody>) {
  const speakers = new Set(utterances?.map((u) => u.speaker));
  const words =
    utterances && speakers.size > 1 ? utterances.map((u) => `Speaker ${u.speaker}: ${u.text}`).join("\n") : (text ?? "");
  return { words: words.trim(), removed: words.match(/\[[A-Z][A-Z_]+\]/g)?.length ?? 0 };
}

async function forget(transcript: string) {
  for (const wait of [1_000, 5_000, 0]) {
    try {
      await assembly(`/transcript/${encodeURIComponent(transcript)}`, { method: "DELETE" });
      return;
    } catch {
      if (wait) await new Promise((done) => setTimeout(done, wait));
    }
  }
  console.error("AssemblyAI still holds a transcript that Retort asked it to delete.");
}

export const collect = internalAction({
  args: { id: v.id("calls"), transcript: v.string(), since: v.number() },
  handler: async (ctx, { id, transcript, since }) => {
    try {
      const body = transcriptBody.parse(await assembly(`/transcript/${encodeURIComponent(transcript)}`));
      if (body.status === "queued" || body.status === "processing") {
        const waited = Date.now() - since;
        if (waited > GIVE_UP_AFTER) throw new PartnerError("AssemblyAI did not finish within half an hour.");
        await ctx.scheduler.runAfter(waited < 60_000 ? 4_000 : 15_000, internal.calls.collect, { id, transcript, since });
        return;
      }
      if (body.status === "error") throw new PartnerError("AssemblyAI could not read this recording.");
      const { words, removed } = writeDown(body);
      if (!words) throw new PartnerError("Nobody speaks in this recording.");
      if (words.length > MAX_TEXT) throw new PartnerError("This call is too long. Keep it under about 40 minutes.");
      const draft = await suggest(ctx, id, words);
      await ctx.runMutation(internal.calls.finish, { id, words, removed, draft });
    } catch (error) {
      await ctx.runMutation(internal.calls.fail, { id, error: reason(error) });
    }
    await forget(transcript);
  },
});

// With Hedra connected, the workflow's rented model answers first, and reviewed
// traces show it what a good answer looks like. Without it a person writes one.
async function suggest(ctx: ActionCtx, id: Id<"calls">, words: string) {
  const prompt = await ctx.runQuery(internal.calls.examples, { id });
  if (!prompt) return undefined;
  const started = Date.now();
  try {
    const { text } = await chat(await openKey(ctx, prompt.payer), {
      model: prompt.model,
      messages: [...prompt.messages, { role: "user", content: words }],
      max_tokens: 4_096,
    });
    return { text, model: prompt.model, latencyMs: Date.now() - started };
  } catch (error) {
    reason(error); // Logged. The call is still worth keeping without an answer.
    return undefined;
  }
}

export const examples = internalQuery({
  args: { id: v.id("calls") },
  handler: async (ctx, { id }): Promise<{ payer: Id<"partnerKeys">; model: string; messages: Message[] } | null> => {
    const call = await ctx.db.get(id);
    const workflow = call && (await ctx.db.get(call.workflowId));
    if (!workflow || !call.partnerKey) return null;
    const reviewed = await Promise.all(
      (["corrected", "accepted"] as const).map((status) =>
        ctx.db
          .query("traces")
          .withIndex("by_workflow_and_status_and_capturedAt", (q) => q.eq("workflowId", workflow._id).eq("status", status))
          .order("desc")
          .take(4),
      ),
    );
    const messages = reviewed.flat().flatMap((t) => [
      { role: "user", content: t.input },
      { role: "assistant", content: t.correction ?? t.output },
    ]);
    return messages.length ? { payer: call.partnerKey, model: workflow.rentedModel, messages } : null;
  },
});

export const finish = internalMutation({
  args: {
    id: v.id("calls"),
    words: v.string(),
    removed: v.number(),
    draft: v.optional(v.object({ text: v.string(), model: v.string(), latencyMs: v.number() })),
  },
  handler: async (ctx, { id, words, removed, draft }) => {
    const call = await ctx.db.get(id);
    const workflow = call && (await ctx.db.get(call.workflowId));
    if (!workflow || call.status !== "working") return;
    if (draft) await noteModel(ctx, call.workspaceId, draft.model);
    const traceId = await insertTrace(ctx, workflow, {
      id: `call-${id.slice(0, 12)}`,
      input: words,
      output: draft?.text ?? "",
      model: draft?.model ?? NO_MODEL,
      route: "rented",
      latencyMs: draft?.latencyMs ?? 0,
      costUsd: 0,
      redactions: removed,
    });
    await ctx.db.patch(id, { status: "ready", traceId });
  },
});

export const fail = internalMutation({
  args: { id: v.id("calls"), error: v.string() },
  handler: async (ctx, { id, error }) => {
    if ((await ctx.db.get(id))?.status === "working") await ctx.db.patch(id, { status: "failed", error });
  },
});
