import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { ActionCtx, QueryCtx } from "../_generated/server";
import { sha256 } from "./crypto";
import { PartnerError } from "./partners";

// Customers bring their own Hedra key. It is stored encrypted, and only the
// server can read it: the secret it is locked with is not in the database.

export const vaultReady = () => (process.env.KEY_SECRET ?? "").length >= 32;

export function vaultSecret() {
  if (!vaultReady()) throw new Error("KEY_SECRET is missing or shorter than 32 characters.");
  return process.env.KEY_SECRET!;
}

const lock = async () =>
  await crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(vaultSecret())),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );

/** The place is part of the seal, so text copied to another place does not open there. */
export async function sealText(text: string, place: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encode = new TextEncoder();
  const locked = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encode.encode(place) }, await lock(), encode.encode(text));
  return btoa(String.fromCharCode(...iv, ...new Uint8Array(locked)));
}

export async function openText(sealed: string, place: string) {
  const bytes = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
  const open = { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: new TextEncoder().encode(place) };
  return new TextDecoder().decode(await crypto.subtle.decrypt(open, await lock(), bytes.slice(12)));
}

type Place = { workspaceId: Id<"workspaces">; owner: string };
const place = ({ workspaceId, owner }: Place) => `hedra ${workspaceId} ${owner}`;

export const seal = (key: string, at: Place) => sealText(key, place(at));
export const unseal = ({ sealed, ...at }: Place & { sealed: string }) => openText(sealed, place(at));

/** Opens a key for one job. Keep the result inside the action that asked. */
export async function openKey(ctx: ActionCtx, id: Id<"partnerKeys">): Promise<string> {
  const locked = await ctx.runQuery(internal.vault.row, { id });
  if (!locked) throw new PartnerError("The Hedra key was removed.");
  try {
    return await unseal(locked);
  } catch {
    // The usual reason is that KEY_SECRET was changed after the key was added.
    throw new PartnerError("The saved Hedra key can no longer be opened. Add it again on the Connect page.");
  }
}

/** A team shares its key. */
const TEAM = "team";

/**
 * Whose key this caller may use. Everyone who opens the public sample is its
 * admin, so there a key belongs to the one browser that added it, which proves
 * itself with a secret of its own. Null means no key can be theirs.
 */
export async function keyOwner(workspace: Pick<Doc<"workspaces">, "isSample">, browser: string | undefined) {
  if (!workspace.isSample) return TEAM;
  return browser && /^[0-9a-f]{64}$/.test(browser) ? await sha256(browser) : null;
}

export async function ownedKey(ctx: QueryCtx, workspaceId: Id<"workspaces">, owner: string | null | undefined) {
  if (!owner || !vaultReady()) return null;
  return await ctx.db
    .query("partnerKeys")
    .withIndex("by_workspace_and_owner_and_removedAt", (q) =>
      q.eq("workspaceId", workspaceId).eq("owner", owner).eq("removedAt", undefined),
    )
    .first();
}

export const callersKey = async (ctx: QueryCtx, workspace: Doc<"workspaces">, browser: string | undefined) =>
  await ownedKey(ctx, workspace._id, await keyOwner(workspace, browser));
