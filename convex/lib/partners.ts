import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { limits } from "./limits";

// Partners cost money, so each feature is off until its key is set. Visitors to
// the public sample act as its admin, so there a feature also has to be named in
// SAMPLE_ALLOWS. Hedra is different: customers bring their own key (vault.ts).

const KEYS = { calls: "ASSEMBLYAI_API_KEY", checks: "DAYTONA_API_KEY" } as const;
export type Feature = keyof typeof KEYS;
export const FEATURES = Object.keys(KEYS) as Feature[];

type Workspace = Pick<Doc<"workspaces">, "_id" | "isSample">;
export type FeatureState = "ready" | "no key" | "off in the sample";

export function featureState(workspace: Workspace, feature: Feature): FeatureState {
  if (!process.env[KEYS[feature]]) return "no key";
  const allowed = (process.env.SAMPLE_ALLOWS ?? "").split(",").map((name) => name.trim());
  return workspace.isSample && !allowed.includes(feature) ? "off in the sample" : "ready";
}

export function requireFeature(workspace: Workspace, feature: Feature) {
  const state = featureState(workspace, feature);
  if (state === "no key") throw new ConvexError(`This needs ${KEYS[feature]}, which is not set in Convex.`);
  if (state !== "ready") throw new ConvexError("This is switched off in the public sample, because it costs money to run.");
}

/** Work paid for with a customer's own key. Visitors to the sample get less. */
export async function withinBudget(ctx: MutationCtx, workspace: Workspace, own?: Id<"partnerKeys">) {
  return (await limits.limit(ctx, workspace.isSample ? "samplePaid" : "ownKey", { key: own ?? workspace._id })).ok;
}

/** Work paid for with our key. */
export async function spend(ctx: MutationCtx, workspace: Workspace, feature: Feature) {
  requireFeature(workspace, feature);
  if (!(await limits.limit(ctx, workspace.isSample ? "samplePaid" : "paid", { key: workspace._id })).ok) {
    throw new ConvexError("This workspace has used today's allowance for paid features. Try again tomorrow.");
  }
  if (!workspace.isSample && !(await limits.limit(ctx, "paidTotal")).ok) {
    throw new ConvexError("Retort has reached today's limit for paid features. Try again tomorrow.");
  }
}

/** The caller's own Hedra key, counted against its daily limit. */
export async function spendOwn(ctx: MutationCtx, workspace: Workspace, key: Doc<"partnerKeys"> | null) {
  if (!key) throw new ConvexError(NEEDS_KEY);
  if (!(await withinBudget(ctx, workspace, key._id))) {
    throw new ConvexError("This Hedra key has reached today's limit in Retort. Try again tomorrow.");
  }
  return key._id;
}
export const NEEDS_KEY = "Add your Hedra key first, on the Connect page.";

/** A failure whose message is safe and useful to show to a person. */
export class PartnerError extends Error {}

export const reason = (error: unknown) => {
  if (error instanceof PartnerError) return error.message;
  console.error(error);
  return "Something went wrong on our side. Try again.";
};

export async function callPartner(
  partner: string,
  url: string,
  init: RequestInit,
  { timeout = 30_000, explain }: { timeout?: number; explain?: (status: number, body: string) => string | undefined } = {},
): Promise<Response> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: abort.signal });
    if (response.ok) return new Response(await response.arrayBuffer(), { status: 200, headers: response.headers });
  } catch {
    throw new PartnerError(abort.signal.aborted ? `${partner} took too long to answer.` : `${partner} could not be reached.`);
  } finally {
    clearTimeout(timer);
  }
  const body = (await response.text().catch(() => "")).slice(0, 2_000);
  // Where it went and how it failed. Bodies can quote a customer's text.
  console.error(`${partner} answered ${response.status} to ${new URL(url).pathname.split("/").slice(0, 3).join("/")}`);
  const known =
    explain?.(response.status, body) ??
    (response.status === 401
      ? `${partner} did not accept the key.`
      : response.status === 402
        ? `The ${partner} account has no credit left.`
        : response.status === 403
          ? `The ${partner} key is not allowed to do this.`
          : response.status === 429
            ? `${partner} is busy, or the account is at its limit. Try again in a minute.`
            : undefined);
  throw new PartnerError(known ?? `${partner} answered with an error (${response.status}).`);
}
