import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { audit } from "./lib/access";
import { findKey, spendKey } from "./lib/keys";
import { redact } from "./lib/redact";

// The trainer's side of a run. Trainers ask for work, so they can sit behind a
// firewall. Each claim gets a new attempt number, and a trainer holding an old
// one is told to stop.

const SILENT_AFTER = 10 * 60_000;
const PAGE = 50;

const held = { keyHash: v.string(), run: v.string(), attempt: v.number() };

const COMPARE_LABEL = {
  whole: "Whole answer correct",
  sentence: "First sentence correct",
  json: "JSON fields correct",
} as const;

async function heldRun(ctx: QueryCtx, key: Doc<"apiKeys">, name: string, attempt: number) {
  const run = await ctx.db
    .query("runs")
    .withIndex("by_workspace_and_name", (q) => q.eq("workspaceId", key.workspaceId).eq("name", name))
    .unique();
  return run?.status === "training" && run.job?.attempt === attempt ? { ...run, job: run.job } : null;
}

export const claim = internalMutation({
  args: { keyHash: v.string() },
  handler: async (ctx, { keyHash }) => {
    const key = await spendKey(ctx, keyHash, "trainer");
    if (typeof key === "string") return key;
    const oldest = (status: "queued" | "training") =>
      ctx.db
        .query("runs")
        .withIndex("by_workspace_and_status_and_heardAt", (q) =>
          q.eq("workspaceId", key.workspaceId).eq("status", status),
        )
        .first();
    const now = Date.now();
    const lost = await oldest("training");
    const run = lost && (lost.heardAt ?? 0) < now - SILENT_AFTER ? lost : await oldest("queued");
    if (!run?.job) return "empty" as const;

    const attempt = run.job.attempt + 1;
    await ctx.db.patch(run._id, {
      status: "training",
      heardAt: now,
      job: { compare: run.job.compare, target: run.job.target, attempt, step: 0, steps: 0 },
    });
    await audit(ctx, key.workspaceId, `Key ${key.prefix}`, "run.start", run.name);
    return { run: run.name, attempt, baseModel: run.baseModel, method: run.method, compare: run.job.compare };
  },
});

export const examples = internalQuery({
  args: { ...held, cursor: v.union(v.string(), v.null()) },
  handler: async (ctx, { keyHash, run: name, attempt, cursor }) => {
    const key = await findKey(ctx, keyHash, "trainer");
    if (typeof key === "string") return key;
    const run = await heldRun(ctx, key, name, attempt);
    if (!run) return "stopped" as const;
    const { page, isDone, continueCursor } = await ctx.db
      .query("datasetItems")
      .withIndex("by_dataset", (q) => q.eq("datasetId", run.datasetId))
      .paginate({ numItems: PAGE, cursor });
    return {
      // `original` is only sent with test questions: it is for scoring the rented
      // model, never for training.
      examples: page.map((i) =>
        i.test
          ? { test: true, id: i._id, prompt: i.prompt, chosen: i.chosen, original: i.original }
          : { test: false, prompt: i.prompt, chosen: i.chosen, rejected: i.rejected },
      ),
      cursor: isDone ? null : continueCursor,
    };
  },
});

export const progress = internalMutation({
  args: { ...held, step: v.number(), steps: v.number() },
  handler: async (ctx, { keyHash, run: name, attempt, step, steps }) => {
    const key = await spendKey(ctx, keyHash, "trainer");
    if (typeof key === "string") return key;
    const run = await heldRun(ctx, key, name, attempt);
    if (!run) return "stopped" as const;
    await ctx.db.patch(run._id, { heardAt: Date.now(), job: { ...run.job, step, steps } });
    return "ok" as const;
  },
});

// The trained model's own answers, so a score can be checked again later. Sending
// a batch twice changes nothing.
export const answers = internalMutation({
  args: { ...held, answers: v.array(v.object({ id: v.string(), owned: v.string() })) },
  handler: async (ctx, { keyHash, run: name, attempt, answers }) => {
    const key = await spendKey(ctx, keyHash, "trainer");
    if (typeof key === "string") return key;
    const run = await heldRun(ctx, key, name, attempt);
    if (!run) return "stopped" as const;
    for (const { id, owned } of answers) {
      const itemId = ctx.db.normalizeId("datasetItems", id);
      const item = itemId && (await ctx.db.get(itemId));
      if (!item?.test || item.datasetId !== run.datasetId) return "missing" as const;
      const row = { runId: run._id, attempt, itemId: item._id, owned: redact(owned).text };
      const known = await ctx.db
        .query("answers")
        .withIndex("by_run_and_attempt_and_item", (q) =>
          q.eq("runId", run._id).eq("attempt", attempt).eq("itemId", item._id),
        )
        .unique();
      if (known) await ctx.db.replace(known._id, row);
      else await ctx.db.insert("answers", row);
    }
    return "ok" as const;
  },
});

export const uploadUrl = internalMutation({
  args: held,
  handler: async (ctx, { keyHash, run: name, attempt }) => {
    const key = await spendKey(ctx, keyHash, "trainer");
    if (typeof key === "string") return key;
    if (!(await heldRun(ctx, key, name, attempt))) return "stopped" as const;
    return { url: await ctx.storage.generateUploadUrl() };
  },
});

export const finish = internalMutation({
  args: { ...held, rented: v.number(), owned: v.number(), untrained: v.number(), weights: v.string(), adapter: v.optional(v.string()) },
  handler: async (ctx, { keyHash, run: name, attempt, rented, owned, untrained, weights, adapter }) => {
    const key = await spendKey(ctx, keyHash, "trainer");
    if (typeof key === "string") return key;
    const run = await heldRun(ctx, key, name, attempt);
    if (!run) return "stopped" as const;
    const dataset = await ctx.db.get(run.datasetId);
    const file = adapter === undefined ? null : ctx.db.system.normalizeId("_storage", adapter);
    if (adapter !== undefined && !(file && (await ctx.db.system.get(file)))) return "missing" as const;
    if (run.adapter && run.adapter !== file) await ctx.storage.delete(run.adapter);
    await ctx.db.patch(run._id, {
      status: "evaluated",
      adapter: file ?? undefined,
      heardAt: undefined,
      // The trainer reports scores. Retort sets the bar: the target a person
      // chose, or the rented model's own score when that is higher.
      gates: [
        { name: COMPARE_LABEL[run.job.compare], rented, owned, minimum: Math.max(run.job.target, rented) },
      ],
      result: { untrained, tests: dataset?.tests ?? 0, weights },
    });
    await audit(ctx, key.workspaceId, `Key ${key.prefix}`, "run.evaluate", name);
    return "ok" as const;
  },
});

export const fail = internalMutation({
  args: { ...held, error: v.string() },
  handler: async (ctx, { keyHash, run: name, attempt, error }) => {
    const key = await spendKey(ctx, keyHash, "trainer");
    if (typeof key === "string") return key;
    const run = await heldRun(ctx, key, name, attempt);
    if (!run) return "stopped" as const;
    await ctx.db.patch(run._id, { status: "failed", heardAt: undefined, job: { ...run.job, error } });
    await audit(ctx, key.workspaceId, `Key ${key.prefix}`, "run.fail", name);
    return "ok" as const;
  },
});
