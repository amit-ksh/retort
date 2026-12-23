import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { audit, getOwned, requireActor } from "./lib/access";
import { sha256 } from "./lib/crypto";
import { clearedModels, requireCleared } from "./sources";

// One build stays well inside a single transaction. Later builds pick up the rest.
const MAX_ITEMS = 500;

// One prompt in five is held back to test on. The choice depends only on the
// prompt, so a question never moves from the test side to the training side.
export const isTest = async (prompt: string) => parseInt((await sha256(prompt)).slice(0, 8), 16) % 5 === 0;

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "viewer");
    const rows = await ctx.db
      .query("datasets")
      .withIndex("by_workspace_and_createdAt", (q) => q.eq("workspaceId", workspace._id))
      .order("desc")
      .take(100);
    return await Promise.all(
      rows.map(async (d) => ({
        ...d,
        workflowName: (await ctx.db.get(d.workflowId))?.name ?? "Deleted workflow",
      })),
    );
  },
});

export const build = mutation({
  args: { workflowId: v.id("workflows") },
  handler: async (ctx, { workflowId }) => {
    const actor = await requireActor(ctx, "reviewer");
    const workflow = await getOwned(ctx, actor, workflowId);

    const waiting = (status: "corrected" | "accepted") =>
      ctx.db
        .query("traces")
        .withIndex("by_workflow_and_dataset_and_status_and_model", (q) =>
          q.eq("workflowId", workflowId).eq("datasetId", undefined).eq("status", status),
        );
    const cleared = await clearedModels(ctx, actor.workspace._id);
    const picked = await waiting("corrected").take(MAX_ITEMS);
    for (const model of cleared) {
      if (picked.length === MAX_ITEMS) break;
      picked.push(
        ...(await ctx.db
          .query("traces")
          .withIndex("by_workflow_and_dataset_and_status_and_model", (q) =>
            q.eq("workflowId", workflowId).eq("datasetId", undefined).eq("status", "accepted").eq("model", model),
          )
          .take(MAX_ITEMS - picked.length)),
      );
    }
    if (picked.length === 0) {
      const heldBack = await waiting("accepted").first();
      throw new ConvexError(
        heldBack
          ? `These answers came from ${heldBack.model}, which is not cleared for training. Clear it below, or correct them yourself.`
          : "Review some traces first.",
      );
    }

    const items = await Promise.all(
      picked.map(async (t) => ({
        traceId: t._id,
        prompt: t.input,
        chosen: t.correction ?? t.output,
        // A rejected answer teaches too, so it needs the same clearance.
        rejected: t.correction && cleared.has(t.model) ? t.output : undefined,
        original: t.output,
        test: await isTest(t.input),
      })),
    );
    const models = new Set(picked.filter((t) => !t.correction || cleared.has(t.model)).map((t) => t.model));
    const previous = await ctx.db
      .query("datasets")
      .withIndex("by_workflow_and_version", (q) => q.eq("workflowId", workflowId))
      .order("desc")
      .first();
    const version = (previous?.version ?? 0) + 1;
    const fingerprint = await sha256(
      JSON.stringify(items.map((i) => [i.prompt, i.chosen, i.rejected ?? null])),
    );

    const datasetId = await ctx.db.insert("datasets", {
      workspaceId: actor.workspace._id,
      workflowId,
      version,
      examples: items.length,
      corrections: picked.filter((t) => t.correction).length,
      preferences: items.filter((i) => i.rejected !== undefined).length,
      tests: items.filter((i) => i.test).length,
      models: [...models],
      fingerprint,
      createdBy: actor.name,
      createdAt: Date.now(),
    });
    for (const item of items) {
      await ctx.db.insert("datasetItems", { datasetId, ...item });
      await ctx.db.patch(item.traceId, { datasetId });
    }
    await ctx.db.patch(workflowId, { ready: workflow.ready - items.length });
    await audit(ctx, actor.workspace._id, actor.name, "dataset.build", `${workflow.slug} v${version}`);
    return datasetId;
  },
});

// Export is a mutation so that taking data out always leaves an audit row.
export const exportJsonl = mutation({
  args: { id: v.id("datasets"), format: v.union(v.literal("sft"), v.literal("dpo")) },
  handler: async (ctx, { id, format }) => {
    const actor = await requireActor(ctx, "admin");
    const dataset = await getOwned(ctx, actor, id);
    await requireCleared(ctx, dataset);
    const workflow = await getOwned(ctx, actor, dataset.workflowId);
    const items = await ctx.db
      .query("datasetItems")
      .withIndex("by_dataset", (q) => q.eq("datasetId", id))
      .take(MAX_ITEMS);
    const user = (content: string) => ({ role: "user", content });
    const assistant = (content: string) => ({ role: "assistant", content });
    const lines =
      format === "sft"
        ? items.map((i) => ({ messages: [user(i.prompt), assistant(i.chosen)] }))
        : items.flatMap((i) =>
            i.rejected === undefined
              ? []
              : [
                  {
                    prompt: [user(i.prompt)],
                    chosen: [assistant(i.chosen)],
                    rejected: [assistant(i.rejected)],
                  },
                ],
          );
    const target = `${workflow.slug}-v${dataset.version}-${format}`;
    await audit(ctx, actor.workspace._id, actor.name, "dataset.export", target);
    return {
      filename: `${target}.jsonl`,
      content: lines.map((l) => JSON.stringify(l)).join("\n") + "\n",
    };
  },
});
