import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { limits } from "./limits";

// An app key can only send. A trainer key can only train, which includes reading
// datasets, so a key that leaks from an app never exposes one.
export type KeyKind = Doc<"apiKeys">["kind"];
export type KeyProblem = "unauthorized" | "forbidden" | "limited";

export async function findKey(ctx: QueryCtx, hash: string, kind: KeyKind): Promise<Doc<"apiKeys"> | KeyProblem> {
  const key = await ctx.db
    .query("apiKeys")
    .withIndex("by_hash", (q) => q.eq("hash", hash))
    .unique();
  if (!key || key.revokedAt !== undefined) return "unauthorized";
  return key.kind === kind ? key : "forbidden";
}

export async function spendKey(ctx: MutationCtx, hash: string, kind: KeyKind): Promise<Doc<"apiKeys"> | KeyProblem> {
  const key = await findKey(ctx, hash, kind);
  if (typeof key === "string") return key;
  const { ok } = await limits.limit(ctx, kind, { key: key.workspaceId });
  return ok ? key : "limited";
}
