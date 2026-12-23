import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { audit, getOwned, requireActor } from "./lib/access";

// Many providers forbid training on their models' answers. A model's answers
// stay out of every dataset until an admin says its terms allow it. Answers
// written by people are always allowed.

const MAX_SOURCES = 100;

const sourcesOf = (ctx: QueryCtx, workspaceId: Id<"workspaces">) =>
  ctx.db
    .query("sources")
    .withIndex("by_workspace_and_model", (q) => q.eq("workspaceId", workspaceId))
    .take(MAX_SOURCES);

export async function clearedModels(ctx: QueryCtx, workspaceId: Id<"workspaces">): Promise<Set<string>> {
  return new Set((await sourcesOf(ctx, workspaceId)).filter((s) => s.mayTrain).map((s) => s.model));
}

// Called for every trace. A model nobody has decided about starts out blocked.
export async function noteModel(ctx: MutationCtx, workspaceId: Id<"workspaces">, model: string) {
  const known = await ctx.db
    .query("sources")
    .withIndex("by_workspace_and_model", (q) => q.eq("workspaceId", workspaceId).eq("model", model))
    .unique();
  if (!known) await ctx.db.insert("sources", { workspaceId, model, mayTrain: false });
}

// Clearance can be withdrawn after a dataset is built, so it is checked again
// each time the dataset is about to be used.
export async function requireCleared(ctx: QueryCtx, dataset: Doc<"datasets">) {
  const cleared = await clearedModels(ctx, dataset.workspaceId);
  const blocked = dataset.models.filter((m) => !cleared.has(m));
  if (blocked.length) {
    throw new ConvexError(`This dataset holds answers from ${blocked.join(", ")}, which may not be used for training.`);
  }
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "viewer");
    return await sourcesOf(ctx, workspace._id);
  },
});

export const decide = mutation({
  args: { id: v.id("sources"), mayTrain: v.boolean() },
  handler: async (ctx, { id, mayTrain }) => {
    const actor = await requireActor(ctx, "admin");
    const source = await getOwned(ctx, actor, id);
    if (source.mayTrain === mayTrain) return;
    await ctx.db.patch(id, { mayTrain, decidedBy: actor.name, decidedAt: Date.now() });
    await audit(ctx, actor.workspace._id, actor.name, mayTrain ? "source.clear" : "source.block", source.model);
  },
});
