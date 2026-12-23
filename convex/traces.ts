import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { audit, getOwned, requireActor } from "./lib/access";
import { redact } from "./lib/redact";
import { reviewStatus } from "./schema";

export const list = query({
  args: {
    status: reviewStatus,
    workflowId: v.optional(v.id("workflows")),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { status, workflowId, paginationOpts }) => {
    const actor = await requireActor(ctx, "viewer");
    if (workflowId) await getOwned(ctx, actor, workflowId);
    const rows = workflowId
      ? ctx.db
          .query("traces")
          .withIndex("by_workflow_and_status_and_capturedAt", (q) =>
            q.eq("workflowId", workflowId).eq("status", status),
          )
      : ctx.db
          .query("traces")
          .withIndex("by_workspace_and_status_and_capturedAt", (q) =>
            q.eq("workspaceId", actor.workspace._id).eq("status", status),
          );
    return await rows.order("desc").paginate(paginationOpts);
  },
});

export const review = mutation({
  args: {
    id: v.id("traces"),
    verdict: v.union(v.literal("accepted"), v.literal("corrected"), v.literal("discarded")),
    correction: v.optional(v.string()),
  },
  handler: async (ctx, { id, verdict, correction }) => {
    const actor = await requireActor(ctx, "reviewer");
    const trace = await getOwned(ctx, actor, id);
    if (trace.datasetId) throw new ConvexError("This trace is already in a dataset.");
    if (verdict === "accepted" && !trace.output) throw new ConvexError("There is no answer to accept. Write one.");

    let clean: { text: string; count: number } | null = null;
    if (verdict === "corrected") {
      const text = correction?.trim() ?? "";
      if (!text) throw new ConvexError("Write the answer it should have given.");
      if (text.length > 32_000) throw new ConvexError("Keep the correction under 32,000 characters.");
      if (text === trace.output.trim()) {
        throw new ConvexError("The correction matches the original. Accept it instead.");
      }
      clean = redact(text);
    }

    const wasReady = trace.status === "accepted" || trace.status === "corrected";
    const isReady = verdict !== "discarded";
    const workflow = await getOwned(ctx, actor, trace.workflowId);
    await ctx.db.patch(workflow._id, {
      pending: workflow.pending - (trace.status === "pending" ? 1 : 0),
      ready: workflow.ready + Number(isReady) - Number(wasReady),
    });
    await ctx.db.patch(id, {
      status: verdict,
      correction: clean?.text,
      redactions: trace.redactions + (clean?.count ?? 0),
      reviewedBy: actor.name,
      reviewedAt: Date.now(),
    });
    await audit(ctx, actor.workspace._id, actor.name, `trace.${verdict}`, trace.externalId);
  },
});
