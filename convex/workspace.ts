import { ConvexError, v } from "convex/values";
import { mutation, query, action, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { audit, getOwned, requireActor } from "./lib/access";
import { sha256 } from "./lib/crypto";
import { limits } from "./lib/limits";
import { FEATURES, featureState, type Feature, type FeatureState } from "./lib/partners";
import { keyOwner } from "./lib/vault";
import { keyKind } from "./schema";

const WINDOW_DAYS = 30;

export const overview = query({
  args: {},
  handler: async (ctx) => {
    const { workspace, role, name } = await requireActor(ctx, "viewer");
    const workflows = await ctx.db
      .query("workflows")
      .withIndex("by_workspace_and_slug", (q) => q.eq("workspaceId", workspace._id))
      .take(100);
    const latest = await ctx.db
      .query("dailyUsage")
      .withIndex("by_workspace_and_day", (q) => q.eq("workspaceId", workspace._id))
      .order("desc")
      .first();

    // Anchor the window on the newest day with data, not on the clock: a query
    // that reads the clock would not be cached.
    const days: { day: string; rented: number; owned: number }[] = [];
    const perWorkflow = new Map<string, { rented: number; owned: number }>();
    if (latest) {
      const end = Date.parse(`${latest.day}T00:00:00Z`);
      for (let i = WINDOW_DAYS - 1; i >= 0; i--) {
        const day = new Date(end - i * 86_400_000).toISOString().slice(0, 10);
        days.push({ day, rented: 0, owned: 0 });
      }
      const byDay = new Map(days.map((d) => [d.day, d]));
      const usage = await ctx.db
        .query("dailyUsage")
        .withIndex("by_workspace_and_day", (q) =>
          q.eq("workspaceId", workspace._id).gte("day", days[0].day),
        )
        .take(WINDOW_DAYS * 100);
      for (const row of usage) {
        const d = byDay.get(row.day);
        if (d) {
          d.rented += row.rented;
          d.owned += row.owned;
        }
        const w = perWorkflow.get(row.workflowId) ?? { rented: 0, owned: 0 };
        w.rented += row.rented;
        w.owned += row.owned;
        perWorkflow.set(row.workflowId, w);
      }
    }
    return {
      workspace: {
        name: workspace.name,
        isSample: workspace.isSample,
        resets: workspace.isSample && process.env.SAMPLE_RESET === "true",
      },
      actor: { name, role },
      days,
      workflows: workflows.map((w) => ({
        _id: w._id,
        name: w.name,
        rentedModel: w.rentedModel,
        ownedModel: w.ownedModel ?? null,
        pending: w.pending,
        ready: w.ready,
        ...(perWorkflow.get(w._id) ?? { rented: 0, owned: 0 }),
      })),
    };
  },
});

/** Which partner features can be used here. Never says anything about the keys. */
export const partners = query({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "viewer");
    return Object.fromEntries(FEATURES.map((f) => [f, featureState(workspace, f)])) as Record<Feature, FeatureState>;
  },
});

export const auditLog = query({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "viewer");
    return await ctx.db
      .query("auditEvents")
      .withIndex("by_workspace_and_at", (q) => q.eq("workspaceId", workspace._id))
      .order("desc")
      .take(1_000);
  },
});

export const listKeys = query({
  args: {},
  handler: async (ctx) => {
    const { workspace } = await requireActor(ctx, "admin");
    const keys = await ctx.db
      .query("apiKeys")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspace._id))
      .order("desc")
      .take(50);
    return keys.map(({ _id, name, kind, prefix, createdAt, revokedAt }) => ({
      _id,
      name,
      kind,
      prefix,
      createdAt,
      revokedAt: revokedAt ?? null,
    }));
  },
});

// An action, because mutations have no secure randomness. The key is returned
// once and only its hash is stored.
export const createKey = action({
  args: { name: v.string(), kind: keyKind, browser: v.optional(v.string()) },
  handler: async (ctx, { name, kind, browser }): Promise<string> => {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const key = `rt_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
    await ctx.runMutation(internal.workspace.storeKey, {
      name: name.trim().slice(0, 60) || "Untitled key",
      kind,
      prefix: key.slice(0, 9),
      hash: await sha256(key),
      browser,
    });
    return key;
  },
});

export const storeKey = internalMutation({
  args: { name: v.string(), kind: keyKind, prefix: v.string(), hash: v.string(), browser: v.optional(v.string()) },
  handler: async (ctx, { browser, ...args }) => {
    const actor = await requireActor(ctx, "admin");
    const { ok } = await limits.limit(ctx, "newKey", { key: actor.workspace._id });
    if (!ok) throw new ConvexError("That is a lot of keys. Wait a few minutes and try again.");
    await ctx.db.insert("apiKeys", {
      ...args,
      owner: (await keyOwner(actor.workspace, browser)) ?? undefined,
      workspaceId: actor.workspace._id,
      createdAt: Date.now(),
    });
    await audit(ctx, actor.workspace._id, actor.name, "key.create", args.prefix);
  },
});

export const revokeKey = mutation({
  args: { id: v.id("apiKeys") },
  handler: async (ctx, { id }) => {
    const actor = await requireActor(ctx, "admin");
    const key = await getOwned(ctx, actor, id);
    if (key.revokedAt !== undefined) return;
    await ctx.db.patch(id, { revokedAt: Date.now() });
    await audit(ctx, actor.workspace._id, actor.name, "key.revoke", key.prefix);
  },
});
