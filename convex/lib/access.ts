import { ConvexError } from "convex/values";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";

export type Role = "viewer" | "reviewer" | "admin";
const RANK: Record<Role, number> = { viewer: 0, reviewer: 1, admin: 2 };

export type Actor = { workspace: Doc<"workspaces">; role: Role; name: string };

function toRole(claim: unknown): Role {
  return claim === "admin" || claim === "reviewer" ? claim : "viewer";
}

// The verified token, or null for a signed-out visitor. "refused" is a real
// WorkOS token that was issued to another app in the same WorkOS environment.
export async function signedIn(ctx: QueryCtx | ActionCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const ours = process.env.WORKOS_CLIENT_ID;
  return ours && identity.client_id === ours ? identity : "refused";
}

// The only place a workspace is chosen. Callers never pass a workspace id, so a
// client cannot ask for someone else's tenant.
export async function requireActor(ctx: QueryCtx, minimum: Role): Promise<Actor> {
  const identity = await signedIn(ctx);
  if (identity === "refused") throw new ConvexError("This sign-in is for another app.");
  let actor: Actor | null = null;

  if (identity) {
    const org = identity.org_id;
    if (typeof org === "string") {
      const workspace = await ctx.db
        .query("workspaces")
        .withIndex("by_externalOrgId", (q) => q.eq("externalOrgId", org))
        .unique();
      if (workspace) {
        const person = await ctx.db
          .query("people")
          .withIndex("by_userId", (q) => q.eq("userId", identity.subject))
          .unique();
        actor = {
          workspace,
          role: toRole(identity.role),
          name: person?.name ?? identity.subject,
        };
      }
    }
  } else if (process.env.SAMPLE_MODE === "true") {
    // Signed-out visitors reach the sample workspace only, and only when the
    // deployment opts in.
    const workspace = await ctx.db
      .query("workspaces")
      .withIndex("by_slug", (q) => q.eq("slug", "sample"))
      .unique();
    if (workspace?.isSample) actor = { workspace, role: "admin", name: "Sample visitor" };
  }

  if (!actor) throw new ConvexError("Sign in to open a workspace.");
  if (RANK[actor.role] < RANK[minimum]) {
    throw new ConvexError(`This needs the ${minimum} role. You have ${actor.role}.`);
  }
  return actor;
}

// Loads a row and hides it when it belongs to another workspace.
export async function getOwned<T extends Exclude<TableNames, "workspaces" | "datasetItems" | "answers" | "people">>(
  ctx: QueryCtx,
  actor: Actor,
  id: Id<T>,
): Promise<Doc<T>> {
  const row = await ctx.db.get(id);
  if (!row || !("workspaceId" in row) || row.workspaceId !== actor.workspace._id) {
    throw new ConvexError("Not found.");
  }
  return row;
}

export async function audit(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  actor: string,
  action: string,
  target: string,
) {
  await ctx.db.insert("auditEvents", { workspaceId, actor, action, target, at: Date.now() });
}
