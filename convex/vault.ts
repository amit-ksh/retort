import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query, type MutationCtx } from "./_generated/server";
import { close } from "./hosting";
import { audit, requireActor } from "./lib/access";
import { balance } from "./lib/hedra";
import { limits } from "./lib/limits";
import { reason } from "./lib/partners";
import { callersKey, keyOwner, seal, vaultReady } from "./lib/vault";

// A customer's own Hedra key: added, used and forgotten here. No function
// returns it, and it is never an argument that Convex keeps, only its row's id.

// Stopping a rented GPU needs the key, and is retried for five minutes.
const LAST_USE = 10 * 60_000;

/** The key this caller can use. Shows its last four characters, never the rest. */
export const mine = query({
  args: { browser: v.optional(v.string()) },
  handler: async (ctx, { browser }) => {
    const { workspace, role } = await requireActor(ctx, "viewer");
    const key = await callersKey(ctx, workspace, browser);
    return {
      available: vaultReady(),
      canChange: role === "admin",
      isSample: workspace.isSample,
      key: key && { ending: key.ending, addedBy: key.addedBy, createdAt: key.createdAt },
    };
  },
});

export const save = action({
  args: { key: v.string(), browser: v.optional(v.string()) },
  handler: async (ctx, { key: typed, browser }): Promise<{ usd: number | null }> => {
    const at: { workspaceId: Id<"workspaces">; owner: string } = await ctx.runMutation(internal.vault.begin, { browser });
    const key = typed.trim();
    if (!/^[\x21-\x7e]{16,400}$/.test(key)) throw new ConvexError("That does not look like a Hedra key.");
    let usd: number | null;
    try {
      usd = await balance(key); // Free, and Hedra refuses it for a wrong key.
    } catch (error) {
      throw new ConvexError(reason(error));
    }
    await ctx.runMutation(internal.vault.store, { ...at, browser, sealed: await seal(key, at), ending: key.slice(-4) });
    return { usd };
  },
});

export const begin = internalMutation({
  args: { browser: v.optional(v.string()) },
  handler: async (ctx, { browser }) => {
    const { workspace } = await requireActor(ctx, "admin");
    if (!vaultReady()) throw new ConvexError("Keys cannot be stored yet: KEY_SECRET is not set in Convex.");
    const owner = await keyOwner(workspace, browser);
    if (!owner) throw new ConvexError("This browser could not be recognised. Reload the page and try again.");
    const { ok } = await limits.limit(ctx, "newKey", { key: `hedra ${workspace._id}` });
    if (!ok) throw new ConvexError("Too many keys were tried. Wait a few minutes and try again.");
    return { workspaceId: workspace._id, owner };
  },
});

export const store = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    owner: v.string(),
    browser: v.optional(v.string()),
    sealed: v.string(),
    ending: v.string(),
  },
  handler: async (ctx, { browser, ...row }) => {
    const { workspace, name } = await requireActor(ctx, "admin");
    // The key was sealed for this place. It could have changed while Hedra answered.
    if (workspace._id !== row.workspaceId) throw new ConvexError("The workspace changed. Try again.");
    const old = await callersKey(ctx, workspace, browser);
    if (old) await forget(ctx, old);
    await ctx.db.insert("partnerKeys", { ...row, addedBy: name, createdAt: Date.now() });
    await audit(ctx, workspace._id, name, "hedra.connect", "Hedra key");
  },
});

export const remove = mutation({
  args: { browser: v.optional(v.string()) },
  handler: async (ctx, { browser }) => {
    const { workspace, name } = await requireActor(ctx, "admin");
    const key = await callersKey(ctx, workspace, browser);
    if (!key) return;
    await forget(ctx, key);
    await audit(ctx, workspace._id, name, "hedra.disconnect", "Hedra key");
  },
});

/** Stops what the key is paying for, then deletes it. */
async function forget(ctx: MutationCtx, key: Doc<"partnerKeys">) {
  let hosting = false;
  for (const status of ["starting", "ready"] as const) {
    const hosts = await ctx.db
      .query("hosts")
      .withIndex("by_partnerKey_and_status", (q) => q.eq("partnerKey", key._id).eq("status", status))
      .take(100);
    for (const host of hosts) await close(ctx, host);
    hosting ||= hosts.length > 0;
  }
  if (!hosting) return await ctx.db.delete(key._id);
  await ctx.db.patch(key._id, { removedAt: Date.now() });
  await ctx.scheduler.runAfter(LAST_USE, internal.vault.erase, { id: key._id });
}

export const erase = internalMutation({
  args: { id: v.id("partnerKeys") },
  handler: async (ctx, { id }) => {
    if (await ctx.db.get(id)) await ctx.db.delete(id);
  },
});

/** Deletes every key of a sample workspace that has been replaced. */
export const clear = internalMutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    const keys = await ctx.db
      .query("partnerKeys")
      .withIndex("by_workspace_and_owner_and_removedAt", (q) => q.eq("workspaceId", workspaceId))
      .take(100);
    for (const key of keys) await ctx.db.delete(key._id);
    if (keys.length === 100) await ctx.scheduler.runAfter(0, internal.vault.clear, { workspaceId });
  },
});
export const clearLater = (ctx: MutationCtx, workspaceId: Id<"workspaces">) =>
  ctx.scheduler.runAfter(LAST_USE, internal.vault.clear, { workspaceId });

export const row = internalQuery({
  args: { id: v.id("partnerKeys") },
  handler: async (ctx, { id }) => {
    const key = await ctx.db.get(id);
    return key && { workspaceId: key.workspaceId, owner: key.owner, sealed: key.sealed };
  },
});
