import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx } from "./_generated/server";
import { audit, getOwned, requireActor } from "./lib/access";
import { hmac } from "./lib/crypto";
import { createSandbox, getSandbox, gpus, stopSandbox } from "./lib/hedra";
import { PartnerError, reason, spendOwn } from "./lib/partners";
import { callersKey, openKey, vaultSecret } from "./lib/vault";
import { hostStatus } from "./schema";

// Runs an approved model on a GPU rented from Hedra by the hour, with the
// customer's own key. Optional: a company can serve the same weights itself.
//
// Three things stop a forgotten model from costing money: an end time chosen at
// the start, a stop after 15 quiet minutes, and a stop when the run is retired.

const PORT = 8_000;
const QUIET_SECONDS = 15 * 60;
const START_WITHIN = 25 * 60_000;
export const MODEL_NAME = "owned";

/** The model server's password. Worked out when needed, so it is never stored. */
export const serverKey = async (id: Id<"hosts">) => await hmac(vaultSecret(), `host ${id}`);

const live = (host: Doc<"hosts"> | null) => host?.status === "starting" || host?.status === "ready";

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "viewer");
    const hosts = await ctx.db
      .query("hosts")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspace._id))
      .order("desc")
      .take(50);
    return hosts.map(({ _id, runId, status, gpu, usdPerHour, hours, chargedUsd, error, createdAt }) => ({
      _id, runId, status, gpu, usdPerHour, hours, chargedUsd, error, createdAt,
    }));
  },
});

/** GPUs on offer, at this account's own prices. */
export const offers = action({
  args: { browser: v.optional(v.string()) },
  handler: async (ctx, { browser }): Promise<Awaited<ReturnType<typeof gpus>>> => {
    const payer: Id<"partnerKeys"> = await ctx.runQuery(internal.checks.payer, { browser });
    try {
      return await gpus(await openKey(ctx, payer));
    } catch (error) {
      throw new ConvexError(reason(error));
    }
  },
});

export const start = mutation({
  args: { runId: v.id("runs"), gpu: v.string(), hours: v.number(), usdPerHour: v.number(), browser: v.optional(v.string()) },
  handler: async (ctx, { runId, gpu, hours, usdPerHour, browser }) => {
    const actor = await requireActor(ctx, "admin");
    const run = await getOwned(ctx, actor, runId);
    if (run.status !== "promoted") throw new ConvexError("Promote this run first. Only an approved model can be hosted.");
    if (!run.adapter) throw new ConvexError("The trained weights are only on your trainer. Train with --share to host them here.");
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(gpu)) throw new ConvexError("Choose a GPU.");
    if (!Number.isInteger(hours) || hours < 1 || hours > 24) throw new ConvexError("Choose between 1 and 24 hours.");
    for (const status of ["starting", "ready"] as const) {
      const other = await ctx.db
        .query("hosts")
        .withIndex("by_workflow_and_status", (q) => q.eq("workflowId", run.workflowId).eq("status", status))
        .first();
      if (other) throw new ConvexError("This workflow already has a hosted model.");
    }
    const partnerKey = await spendOwn(ctx, actor.workspace, await callersKey(ctx, actor.workspace, browser));
    const id = await ctx.db.insert("hosts", {
      workspaceId: actor.workspace._id,
      workflowId: run.workflowId,
      runId,
      partnerKey,
      status: "starting",
      gpu,
      usdPerHour,
      hours,
      createdBy: actor.name,
      createdAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.hosting.create, { id });
    await audit(ctx, actor.workspace._id, actor.name, "host.start", `${run.name} on ${gpu}, up to ${hours} h`);
  },
});

export const stop = mutation({
  args: { id: v.id("hosts") },
  handler: async (ctx, { id }) => {
    const actor = await requireActor(ctx, "admin");
    const host = await getOwned(ctx, actor, id);
    if (!live(host)) return;
    await close(ctx, host);
    await audit(ctx, actor.workspace._id, actor.name, "host.stop", (await ctx.db.get(host.runId))?.name ?? "");
  },
});

export async function close(ctx: MutationCtx, host: Doc<"hosts">) {
  await ctx.db.patch(host._id, { status: "stopped" });
  if (host.sandbox) await ctx.scheduler.runAfter(0, internal.hosting.shutDown, { sandbox: host.sandbox, partnerKey: host.partnerKey });
}

/** Stops whatever is hosted for a workflow. */
export async function closeAll(ctx: MutationCtx, workflowId: Id<"workflows">) {
  for (const status of ["starting", "ready"] as const) {
    const hosts = await ctx.db
      .query("hosts")
      .withIndex("by_workflow_and_status", (q) => q.eq("workflowId", workflowId).eq("status", status))
      .take(10);
    for (const host of hosts) await close(ctx, host);
  }
}

// Checks the weights against the fingerprint the trainer reported, then serves
// them. A changed file never answers a customer.
const SERVE = `python3 - <<'EOF' && exec vllm serve "$BASE_MODEL" --port ${PORT} --enable-lora --max-lora-rank 64 --lora-modules ${MODEL_NAME}=/tmp/adapter
import hashlib, os, urllib.request, zipfile
urllib.request.urlretrieve(os.environ["ADAPTER_URL"], "/tmp/adapter.zip")
os.makedirs("/tmp/adapter", exist_ok=True)
with zipfile.ZipFile("/tmp/adapter.zip") as z:
    for name in ("adapter_config.json", "adapter_model.safetensors"):
        with z.open(name) as source, open("/tmp/adapter/" + name, "wb") as target:
            target.write(source.read())
found = hashlib.sha256(open("/tmp/adapter/adapter_model.safetensors", "rb").read()).hexdigest()
if found != os.environ["ADAPTER_SHA256"]:
    raise SystemExit("The weights do not match the fingerprint of the approved run.")
EOF`;

export const plan = internalQuery({
  args: { id: v.id("hosts") },
  handler: async (ctx, { id }) => {
    const host = await ctx.db.get(id);
    if (host?.status !== "starting") return null;
    const run = await ctx.db.get(host.runId);
    if (!run?.adapter) return null;
    return {
      partnerKey: host.partnerKey,
      gpu: host.gpu,
      hours: host.hours,
      baseModel: run.baseModel,
      adapterUrl: await ctx.storage.getUrl(run.adapter),
      sha256: /sha256:([0-9a-f]{64})$/.exec(run.result?.weights ?? "")?.[1],
    };
  },
});

export const create = internalAction({
  args: { id: v.id("hosts") },
  handler: async (ctx, { id }) => {
    const plan = await ctx.runQuery(internal.hosting.plan, { id });
    if (!plan) return;
    // Known before Hedra answers, so it can be stopped even if the answer is lost.
    const name = `retort-${id.slice(0, 20)}`;
    let key: string | undefined; // Set once Hedra has been asked for a GPU
    try {
      const { adapterUrl, sha256 } = plan;
      if (!adapterUrl || !sha256) throw new PartnerError("This run has no fingerprint for its weights, so it cannot be hosted.");
      const from = new URL(adapterUrl);
      if (from.protocol !== "https:") throw new PartnerError("A GPU on the internet cannot read weights from a local Convex.");
      if (!/^[\w.-]+\/[\w.-]+$/.test(plan.baseModel)) {
        throw new PartnerError("The base model needs its full Hugging Face name, such as Qwen/Qwen3-0.6B.");
      }
      key = await openKey(ctx, plan.partnerKey);
      const sandbox = await createSandbox(key, {
        name,
        image: "vllm/vllm-openai:latest",
        gpu: `${plan.gpu}:1`,
        command: ["bash", "-c", SERVE],
        env: {
          BASE_MODEL: plan.baseModel,
          ADAPTER_URL: adapterUrl,
          ADAPTER_SHA256: sha256,
          VLLM_API_KEY: await serverKey(id),
        },
        ports: [{ port: PORT, health: "/health" }],
        egress: { default: true, hosts: [from.hostname] },
        ttl_seconds: plan.hours * 3_600,
        stop_after_inactive_seconds: QUIET_SECONDS,
      });
      const wanted = await ctx.runMutation(internal.hosting.observe, {
        id,
        sandbox: sandbox.id,
        usdPerHour: sandbox.billing.usd_per_hour,
      });
      if (!wanted) await stopSandbox(key, sandbox.id); // Someone pressed Stop meanwhile.
      else await ctx.scheduler.runAfter(15_000, internal.hosting.watch, { id });
    } catch (error) {
      if (key) await stopSandbox(key, name).catch(() => {});
      await ctx.runMutation(internal.hosting.observe, { id, status: "failed", error: reason(error) });
    }
  },
});

/** Records news about a host. False once nobody wants it any more. */
export const observe = internalMutation({
  args: {
    id: v.id("hosts"),
    status: v.optional(hostStatus),
    sandbox: v.optional(v.string()),
    usdPerHour: v.optional(v.number()),
    url: v.optional(v.string()),
    chargedUsd: v.optional(v.number()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { id, ...news }) => {
    const host = await ctx.db.get(id);
    if (!host || !live(host)) return false;
    await ctx.db.patch(id, news);
    return true;
  },
});

export const current = internalQuery({
  args: { id: v.id("hosts") },
  handler: async (ctx, { id }) => {
    const host = await ctx.db.get(id);
    return live(host) ? host : null;
  },
});

export const watch = internalAction({
  args: { id: v.id("hosts") },
  handler: async (ctx, { id }) => {
    const host = await ctx.runQuery(internal.hosting.current, { id });
    if (!host?.sandbox) return;
    let next = host.status === "ready" ? 120_000 : 15_000;
    try {
      const key = await openKey(ctx, host.partnerKey);
      const { status, end_message, url, internet_url, instances, billing } = await getSandbox(key, host.sandbox);
      const chargedUsd = billing.charged_usd ?? undefined;
      const over = status === "ended" || status === "failed" || status === "stopping";
      const address = internet_url ?? url;
      if (over) {
        const early = host.status === "starting" || status === "failed";
        await ctx.runMutation(internal.hosting.observe, {
          id,
          chargedUsd,
          status: early ? "failed" : "stopped",
          error: early ? (end_message ?? "The model server stopped before it was ready.") : undefined,
        });
        return;
      }
      if (host.status === "starting" && Date.now() - host.createdAt > START_WITHIN) {
        await stopSandbox(key, host.sandbox);
        await ctx.runMutation(internal.hosting.observe, {
          id,
          chargedUsd,
          status: "failed",
          error: "No GPU was ready within 25 minutes, so it was stopped.",
        });
        return;
      }
      const ready = status === "active" && !!address && !!instances?.some((i) => i.ready_at);
      await ctx.runMutation(internal.hosting.observe, {
        id,
        chargedUsd,
        ...(ready && host.status === "starting" ? { status: "ready" as const, url: address } : {}),
      });
    } catch (error) {
      reason(error); // Logged. Hedra being away for a moment says nothing about the model.
      next = 60_000;
    }
    await ctx.scheduler.runAfter(next, internal.hosting.watch, { id });
  },
});

export const shutDown = internalAction({
  args: { sandbox: v.string(), partnerKey: v.id("partnerKeys"), tries: v.optional(v.number()) },
  handler: async (ctx, { sandbox, partnerKey, tries = 0 }) => {
    try {
      await stopSandbox(await openKey(ctx, partnerKey), sandbox);
    } catch (error) {
      reason(error);
      // It is costing money, so keep asking. Its own end time is the last resort.
      if (tries < 10) await ctx.scheduler.runAfter(30_000, internal.hosting.shutDown, { sandbox, partnerKey, tries: tries + 1 });
    }
  },
});
