import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { audit } from "./lib/access";
import { LOW_CONFIDENCE } from "./lib/contracts";
import { spendKey } from "./lib/keys";
import { redact } from "./lib/redact";
import { gateValidator, routeValidator } from "./schema";
import { noteModel } from "./sources";

async function applyOverride(ctx: MutationCtx, trace: Doc<"traces">, correction: string, by: string) {
  if (trace.datasetId) return false;
  const clean = redact(correction);
  // Someone sent back the same answer, so the model was right.
  const same = clean.text.trim() === trace.output.trim();
  const workflow = await ctx.db.get(trace.workflowId);
  if (!workflow) return false;
  await ctx.db.patch(workflow._id, {
    pending: workflow.pending - (trace.status === "pending" ? 1 : 0),
    ready: workflow.ready + (trace.status === "pending" || trace.status === "discarded" ? 1 : 0),
  });
  await ctx.db.patch(trace._id, {
    ...(same
      ? { status: "accepted" as const, correction: undefined }
      : {
          signal: "override" as const,
          signalDetail: "Changed by a person in your product",
          status: "corrected" as const,
          correction: clean.text,
          redactions: trace.redactions + clean.count,
        }),
    reviewedBy: by,
    reviewedAt: Date.now(),
  });
  return true;
}

type NewTrace = {
  id: string;
  input: string;
  output: string;
  model: string;
  route: "rented" | "owned";
  latencyMs: number;
  costUsd: number;
  confidence?: number;
  error?: string;
  redactions?: number; // Removed before the text got here
};

/** Redacts and stores one answer, and puts it in the review queue. */
export async function insertTrace(ctx: MutationCtx, workflow: Doc<"workflows">, trace: NewTrace): Promise<Id<"traces">> {
  const input = redact(trace.input);
  const output = redact(trace.output);
  const error = trace.error ? redact(trace.error) : null;
  const unsure = trace.confidence !== undefined && trace.confidence < LOW_CONFIDENCE;
  const id = await ctx.db.insert("traces", {
    workspaceId: workflow.workspaceId,
    workflowId: workflow._id,
    externalId: trace.id,
    input: input.text,
    output: output.text,
    model: trace.model,
    route: trace.route,
    latencyMs: trace.latencyMs,
    costMicros: Math.round(trace.costUsd * 1_000_000),
    signal: error ? "error" : unsure ? "low_confidence" : "none",
    signalDetail: error?.text ?? (unsure ? `Confidence ${trace.confidence}` : undefined),
    redactions: input.count + output.count + (error?.count ?? 0) + (trace.redactions ?? 0),
    status: "pending",
    capturedAt: Date.now(),
  });
  await ctx.db.patch(workflow._id, { pending: workflow.pending + 1 });
  return id;
}

/** Counts one live request in the daily totals. */
export async function countRequest(ctx: MutationCtx, workflow: Doc<"workflows">, route: "rented" | "owned", costUsd: number) {
  const day = new Date().toISOString().slice(0, 10);
  const costMicros = Math.round(costUsd * 1_000_000);
  const usage = await ctx.db
    .query("dailyUsage")
    .withIndex("by_workflow_and_day", (q) => q.eq("workflowId", workflow._id).eq("day", day))
    .unique();
  if (usage) {
    await ctx.db.patch(usage._id, { [route]: usage[route] + 1, costMicros: usage.costMicros + costMicros });
  } else {
    await ctx.db.insert("dailyUsage", {
      workspaceId: workflow.workspaceId,
      workflowId: workflow._id,
      day,
      rented: route === "rented" ? 1 : 0,
      owned: route === "owned" ? 1 : 0,
      costMicros,
    });
  }
}

export const recordTrace = internalMutation({
  args: {
    keyHash: v.string(),
    trace: v.object({
      id: v.string(),
      workflow: v.string(),
      input: v.string(),
      output: v.string(),
      model: v.string(),
      route: routeValidator,
      latencyMs: v.number(),
      costUsd: v.number(),
      confidence: v.optional(v.number()),
      error: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { keyHash, trace }) => {
    const key = await spendKey(ctx, keyHash, "app");
    if (typeof key === "string") return key;
    const { workspaceId } = key;

    const existing = await ctx.db
      .query("traces")
      .withIndex("by_workspace_and_externalId", (q) =>
        q.eq("workspaceId", workspaceId).eq("externalId", trace.id),
      )
      .unique();
    if (existing) return "duplicate" as const;

    let workflow = await ctx.db
      .query("workflows")
      .withIndex("by_workspace_and_slug", (q) =>
        q.eq("workspaceId", workspaceId).eq("slug", trace.workflow),
      )
      .unique();
    if (!workflow) {
      const name = trace.workflow.replaceAll("-", " ");
      const id = await ctx.db.insert("workflows", {
        workspaceId,
        slug: trace.workflow,
        name: name.charAt(0).toUpperCase() + name.slice(1),
        rentedModel: trace.model,
        pending: 0,
        ready: 0,
      });
      workflow = (await ctx.db.get(id))!;
    }

    await noteModel(ctx, workspaceId, trace.model);
    await insertTrace(ctx, workflow, trace);
    await countRequest(ctx, workflow, trace.route, trace.costUsd);
    return "created" as const;
  },
});

export const recordOverride = internalMutation({
  args: { keyHash: v.string(), id: v.string(), correction: v.string() },
  handler: async (ctx, { keyHash, id, correction }) => {
    const key = await spendKey(ctx, keyHash, "app");
    if (typeof key === "string") return key;
    const trace = await ctx.db
      .query("traces")
      .withIndex("by_workspace_and_externalId", (q) =>
        q.eq("workspaceId", key.workspaceId).eq("externalId", id),
      )
      .unique();
    if (!trace) return "missing" as const;
    if (!(await applyOverride(ctx, trace, correction, `Key ${key.prefix}`))) return "locked" as const;
    await audit(ctx, key.workspaceId, `Key ${key.prefix}`, "trace.override", id);
    return "ok" as const;
  },
});

export const recordEvaluation = internalMutation({
  args: { keyHash: v.string(), run: v.string(), gates: v.array(gateValidator) },
  handler: async (ctx, { keyHash, run: name, gates }) => {
    const key = await spendKey(ctx, keyHash, "trainer");
    if (typeof key === "string") return key;
    const run = await ctx.db
      .query("runs")
      .withIndex("by_workspace_and_name", (q) =>
        q.eq("workspaceId", key.workspaceId).eq("name", name),
      )
      .unique();
    if (!run) return "missing" as const;
    // A promoted run's scores are the record of why it was promoted.
    if (run.status !== "draft" && run.status !== "evaluated") return "locked" as const;
    await ctx.db.patch(run._id, { gates, status: "evaluated" });
    await audit(ctx, key.workspaceId, `Key ${key.prefix}`, "run.evaluate", name);
    return "ok" as const;
  },
});

export const recordSentryError = internalMutation({
  args: { workspaceSlug: v.string(), externalId: v.string(), title: v.string() },
  handler: async (ctx, { workspaceSlug, externalId, title }) => {
    const workspace = await ctx.db
      .query("workspaces")
      .withIndex("by_slug", (q) => q.eq("slug", workspaceSlug))
      .unique();
    if (!workspace) return false;
    const trace = await ctx.db
      .query("traces")
      .withIndex("by_workspace_and_externalId", (q) =>
        q.eq("workspaceId", workspace._id).eq("externalId", externalId),
      )
      .unique();
    if (!trace || trace.status !== "pending") return false;
    const clean = redact(title);
    await ctx.db.patch(trace._id, {
      signal: "error",
      signalDetail: `Sentry: ${clean.text}`,
      redactions: trace.redactions + clean.count,
    });
    await audit(ctx, workspace._id, "Sentry", "trace.error", externalId);
    return true;
  },
});
