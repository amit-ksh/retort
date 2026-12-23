import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalMutation, query, type ActionCtx, type QueryCtx } from "./_generated/server";
import { audit, signedIn } from "./lib/access";
import { createOrganization, ensureRoles, firstOrganization, organizationName, personName } from "./lib/workos";

async function requirePerson(ctx: ActionCtx) {
  const identity = await signedIn(ctx);
  if (!identity) throw new ConvexError("Sign in first.");
  if (identity === "refused") throw new ConvexError("This sign-in is for another app.");
  return { userId: identity.subject, orgId: typeof identity.org_id === "string" ? identity.org_id : null };
}

const findWorkspace = (ctx: QueryCtx, orgId: string) =>
  ctx.db
    .query("workspaces")
    .withIndex("by_externalOrgId", (q) => q.eq("externalOrgId", orgId))
    .unique();

const findPerson = (ctx: QueryCtx, userId: string) =>
  ctx.db
    .query("people")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();

type Current = { state: "signed-out" | "refused" | "sample" | "ready" } | { state: "new"; orgId: string | null };

// Tells the app which door to show. It never throws, so it is safe to ask first.
export const current = query({
  args: {},
  handler: async (ctx): Promise<Current> => {
    const identity = await signedIn(ctx);
    if (identity === "refused") return { state: "refused" };
    if (!identity) return { state: process.env.SAMPLE_MODE === "true" ? "sample" : "signed-out" };
    const orgId = typeof identity.org_id === "string" ? identity.org_id : null;
    if (orgId && (await findWorkspace(ctx, orgId)) && (await findPerson(ctx, identity.subject))) {
      return { state: "ready" };
    }
    return { state: "new", orgId };
  },
});

type Next = { next: "ready" } | { next: "switch"; orgId: string } | { next: "name" };

// First visit. Names come from WorkOS, never from the browser, because they end
// up in the audit log.
export const open = action({
  args: {},
  handler: async (ctx): Promise<Next> => {
    const { userId, orgId } = await requirePerson(ctx);
    if (!orgId) {
      const existing = await firstOrganization(userId);
      return existing ? { next: "switch", orgId: existing } : { next: "name" };
    }
    const [person, workspace] = await Promise.all([personName(userId), organizationName(orgId)]);
    await ctx.runMutation(internal.account.save, { userId, person, orgId, workspace });
    return { next: "ready" };
  },
});

export const createWorkspace = action({
  args: { name: v.string() },
  handler: async (ctx, args): Promise<string> => {
    const { userId, orgId } = await requirePerson(ctx);
    const name = args.name.trim().slice(0, 80);
    if (!name) throw new ConvexError("Give the workspace a name.");
    // A second click, or a second tab, joins the first workspace.
    const existing = orgId ?? (await firstOrganization(userId));
    if (existing) return existing;
    await ensureRoles();
    return await createOrganization(name, userId);
  },
});

export const save = internalMutation({
  args: { userId: v.string(), person: v.string(), orgId: v.string(), workspace: v.string() },
  handler: async (ctx, { userId, person, orgId, workspace }) => {
    const known = await findPerson(ctx, userId);
    if (known) await ctx.db.patch(known._id, { name: person });
    else await ctx.db.insert("people", { userId, name: person });

    if (await findWorkspace(ctx, orgId)) return;
    const id = await ctx.db.insert("workspaces", {
      slug: orgId,
      name: workspace,
      externalOrgId: orgId,
      isSample: false,
    });
    await audit(ctx, id, person, "workspace.create", workspace);
  },
});
