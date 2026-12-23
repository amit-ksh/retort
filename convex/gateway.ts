import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type ActionCtx } from "./_generated/server";
import { MODEL_NAME, serverKey } from "./hosting";
import { countRequest, insertTrace } from "./ingest";
import type { ChatBody } from "./lib/contracts";
import { chat, chatModels, readCompletion } from "./lib/hedra";
import { spendKey } from "./lib/keys";
import { callPartner, PartnerError, reason, withinBudget } from "./lib/partners";
import { keyOwner, openKey, ownedKey } from "./lib/vault";
import { routeValidator } from "./schema";
import { noteModel } from "./sources";

// One address for a workflow. The approved model answers if it is hosted. If it
// fails or is slow, the rented model answers instead, and the app never notices.

const OWNED_DEADLINE = 10_000;

export const route = internalMutation({
  args: { keyHash: v.string(), workflow: v.string() },
  handler: async (ctx, { keyHash, workflow: slug }) => {
    const key = await spendKey(ctx, keyHash, "app");
    if (typeof key === "string") return key;
    const [workspace, workflow] = await Promise.all([
      ctx.db.get(key.workspaceId),
      ctx.db
        .query("workflows")
        .withIndex("by_workspace_and_slug", (q) => q.eq("workspaceId", key.workspaceId).eq("slug", slug))
        .unique(),
    ]);
    if (!workspace || !workflow) return "missing" as const;
    // In the public sample, a key made in one browser spends that browser's Hedra
    // key and reaches that browser's models, never another visitor's.
    const payer = await ownedKey(ctx, workspace._id, workspace.isSample ? key.owner : await keyOwner(workspace, undefined));
    const host = await ctx.db
      .query("hosts")
      .withIndex("by_workflow_and_status", (q) => q.eq("workflowId", workflow._id).eq("status", "ready"))
      .first();
    const run = host && (await ctx.db.get(host.runId));
    const theirs = !workspace.isSample || host?.partnerKey === payer?._id;
    const owned = host?.url && theirs && run?.status === "promoted" ? { id: host._id, url: host.url, model: run.name } : null;
    const rented = payer && { model: workflow.rentedModel, payer: payer._id };
    if (!owned && !rented) return "unserved" as const;
    // A customer's own traffic has only the key's limit. The public sample has a daily one.
    if (workspace.isSample && !(await withinBudget(ctx, workspace, payer?._id))) return "limited" as const;
    return { workflowId: workflow._id, owned, rented };
  },
});

export const record = internalMutation({
  args: {
    workflowId: v.id("workflows"),
    id: v.string(),
    input: v.string(),
    output: v.string(),
    model: v.string(),
    route: routeValidator,
    latencyMs: v.number(),
    costUsd: v.number(),
  },
  handler: async (ctx, { workflowId, ...trace }) => {
    const workflow = await ctx.db.get(workflowId);
    if (!workflow) return;
    await noteModel(ctx, workflow.workspaceId, trace.model);
    await insertTrace(ctx, workflow, trace);
    await countRequest(ctx, workflow, trace.route, trace.costUsd);
  },
});

// A model learns from one block of text per question, so that is what it is
// asked with, and what the trace keeps.
export const flatten = (messages: ChatBody["messages"]) => messages.map((m) => m.content).join("\n\n");

async function askOwned(host: { id: Id<"hosts">; url: string }, body: ChatBody, question: string) {
  const response = await callPartner(
    "The hosted model",
    `${host.url.replace(/\/$/, "")}/v1/chat/completions`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${await serverKey(host.id)}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL_NAME,
        messages: [{ role: "user", content: question }],
        max_tokens: body.max_tokens,
        temperature: body.temperature ?? 0,
        // Training and scoring both ran with thinking off.
        chat_template_kwargs: { enable_thinking: false },
      }),
    },
    { timeout: OWNED_DEADLINE },
  );
  return readCompletion(await response.json());
}

// Prices change rarely. Each running copy of this code looks them up once an hour.
let prices: { at: number; by: Map<string, { input: number; output: number }> } | undefined;
async function costOf(key: string, model: string, tokensIn: number, tokensOut: number) {
  if (!prices || prices.at < Date.now() - 3_600_000) {
    prices = { at: Date.now(), by: new Map((await chatModels(key).catch(() => [])).map((m) => [m.id, m])) };
  }
  const price = prices.by.get(model);
  return price ? (tokensIn * price.input + tokensOut * price.output) / 1_000_000 : 0;
}

export async function answer(
  ctx: ActionCtx,
  to: {
    workflowId: Id<"workflows">;
    owned: { id: Id<"hosts">; url: string; model: string } | null;
    rented: { model: string; payer: Id<"partnerKeys"> } | null;
  },
  body: ChatBody,
) {
  const question = flatten(body.messages);
  const id = `gw-${crypto.randomUUID()}`;
  const started = Date.now();
  let fellBack = false;

  const done = async (
    route: "owned" | "rented",
    model: string,
    reply: { text: string; tokensIn: number; tokensOut: number },
    costUsd: number,
    latencyMs: number,
  ) => {
    // Recorded in the background, so the caller does not wait for it.
    await ctx.scheduler.runAfter(0, internal.gateway.record, {
      workflowId: to.workflowId,
      id,
      input: question,
      output: reply.text,
      model,
      route,
      latencyMs,
      costUsd,
    });
    return { id, route, model, fellBack, ...reply };
  };

  if (to.owned) {
    try {
      const reply = await askOwned(to.owned, body, question);
      // Paid by the hour, so one more answer costs nothing.
      return await done("owned", to.owned.model, reply, 0, Date.now() - started);
    } catch (error) {
      const why = reason(error);
      if (!to.rented) throw new PartnerError(why);
      fellBack = true;
    }
  }
  const { model, payer } = to.rented!;
  const key = await openKey(ctx, payer);
  const reply = await chat(key, { model, messages: body.messages, max_tokens: body.max_tokens, temperature: body.temperature });
  const latencyMs = Date.now() - started;
  return await done("rented", model, reply, await costOf(key, model, reply.tokensIn, reply.tokensOut), latencyMs);
}
