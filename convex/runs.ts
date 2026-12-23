import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { closeAll } from "./hosting";
import { audit, getOwned, requireActor } from "./lib/access";
import { runPasses } from "./lib/gates";
import { compareValidator } from "./schema";
import { requireCleared } from "./sources";

// Fewer than this and a score says more about luck than about the model.
const MIN_TESTS = 10;

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "viewer");
    const rows = await ctx.db
      .query("runs")
      .withIndex("by_workspace_and_createdAt", (q) => q.eq("workspaceId", workspace._id))
      .order("desc")
      .take(100);
    return await Promise.all(
      rows.map(async (r) => {
        const [workflow, dataset] = await Promise.all([
          ctx.db.get(r.workflowId),
          ctx.db.get(r.datasetId),
        ]);
        return {
          ...r,
          adapter: undefined,
          shared: r.adapter !== undefined,
          workflowName: workflow?.name ?? "Deleted workflow",
          rentedModel: workflow?.rentedModel ?? "",
          datasetVersion: dataset?.version ?? 0,
          examples: dataset?.examples ?? 0,
          tests: dataset?.tests ?? 0,
          passes: runPasses(r.gates),
        };
      }),
    );
  },
});

export const create = mutation({
  args: {
    datasetId: v.id("datasets"),
    baseModel: v.string(),
    method: v.union(v.literal("sft"), v.literal("dpo")),
  },
  handler: async (ctx, { datasetId, baseModel, method }) => {
    const actor = await requireActor(ctx, "reviewer");
    const dataset = await getOwned(ctx, actor, datasetId);
    const workflow = await getOwned(ctx, actor, dataset.workflowId);
    const model = baseModel.trim();
    if (!model || model.length > 128) throw new ConvexError("Name the base model.");
    if (method === "dpo" && dataset.preferences === 0) {
      throw new ConvexError("DPO needs corrected traces. This dataset has none.");
    }
    // Names are how a training job reports back, so they are unique per workspace.
    const prefix = `${workflow.slug}-v${dataset.version}-${method}`;
    let n = 1;
    while (
      await ctx.db
        .query("runs")
        .withIndex("by_workspace_and_name", (q) =>
          q.eq("workspaceId", actor.workspace._id).eq("name", `${prefix}-${n}`),
        )
        .unique()
    ) {
      n++;
    }
    const name = `${prefix}-${n}`;
    await ctx.db.insert("runs", {
      workspaceId: actor.workspace._id,
      workflowId: workflow._id,
      datasetId,
      name,
      baseModel: model,
      method,
      status: "draft",
      gates: [],
      createdBy: actor.name,
      createdAt: Date.now(),
    });
    await audit(ctx, actor.workspace._id, actor.name, "run.create", name);
    return name;
  },
});

export const train = mutation({
  args: { id: v.id("runs"), compare: compareValidator, target: v.number() },
  handler: async (ctx, { id, compare, target }) => {
    // Training hands the dataset to a trainer, so it takes the same role as export.
    const actor = await requireActor(ctx, "admin");
    const run = await getOwned(ctx, actor, id);
    if (run.status !== "draft" && run.status !== "failed") throw new ConvexError("This run has already started.");
    if (!(target > 0 && target <= 1)) throw new ConvexError("Set a score between 1 and 100.");
    const dataset = await getOwned(ctx, actor, run.datasetId);
    await requireCleared(ctx, dataset);
    if (dataset.tests < MIN_TESTS) {
      throw new ConvexError(
        `This dataset has ${dataset.tests} test questions and needs ${MIN_TESTS}. About 50 reviewed traces is enough.`,
      );
    }
    await ctx.db.patch(id, {
      status: "queued",
      heardAt: Date.now(),
      job: { compare, target, attempt: run.job?.attempt ?? 0, step: 0, steps: 0 },
    });
    await audit(ctx, actor.workspace._id, actor.name, "run.train", run.name);
  },
});

// The trainer notices the next time it reports in.
export const cancel = mutation({
  args: { id: v.id("runs") },
  handler: async (ctx, { id }) => {
    const actor = await requireActor(ctx, "admin");
    const run = await getOwned(ctx, actor, id);
    if (run.status !== "queued" && run.status !== "training") throw new ConvexError("This run is not training.");
    await ctx.db.patch(id, { status: "draft", heardAt: undefined });
    await audit(ctx, actor.workspace._id, actor.name, "run.cancel", run.name);
  },
});

export const promote = mutation({
  args: { id: v.id("runs") },
  handler: async (ctx, { id }) => {
    const actor = await requireActor(ctx, "admin");
    const run = await getOwned(ctx, actor, id);
    if (run.status !== "evaluated" && run.status !== "retired") {
      throw new ConvexError("Only an evaluated run can be promoted.");
    }
    if (!runPasses(run.gates)) {
      throw new ConvexError("This run is below at least one gate, so it cannot be promoted.");
    }
    const checks = await ctx.db.query("checks").withIndex("by_run", (q) => q.eq("runId", id)).take(200);
    if (checks.some((c) => c.kind === "grader" && c.status === "running")) {
      throw new ConvexError("A check is still running on this run. Wait for its score.");
    }
    const current = await ctx.db
      .query("runs")
      .withIndex("by_workflow_and_status", (q) =>
        q.eq("workflowId", run.workflowId).eq("status", "promoted"),
      )
      .take(10);
    for (const r of current) await ctx.db.patch(r._id, { status: "retired" });
    await closeAll(ctx, run.workflowId);
    await ctx.db.patch(id, { status: "promoted" });
    await ctx.db.patch(run.workflowId, { ownedModel: run.name });
    await audit(ctx, actor.workspace._id, actor.name, "run.promote", run.name);
  },
});

export const retire = mutation({
  args: { id: v.id("runs") },
  handler: async (ctx, { id }) => {
    const actor = await requireActor(ctx, "admin");
    const run = await getOwned(ctx, actor, id);
    if (run.status !== "promoted") throw new ConvexError("This run is not serving.");
    await closeAll(ctx, run.workflowId);
    await ctx.db.patch(id, { status: "retired" });
    await ctx.db.patch(run.workflowId, { ownedModel: undefined });
    await audit(ctx, actor.workspace._id, actor.name, "run.retire", run.name);
  },
});
