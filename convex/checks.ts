import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { type Actor, audit, getOwned, requireActor } from "./lib/access";
import { runCheck, type Row } from "./lib/daytona";
import { chat, chatModels } from "./lib/hedra";
import { featureState, NEEDS_KEY, reason, spend, spendOwn } from "./lib/partners";
import { mean, scoreAnswer } from "./lib/scoring";
import { callersKey, openKey } from "./lib/vault";

// Two ways to test a trained model harder than the trainer did. A customer's own
// check becomes a gate. A rented model's score is only for comparison.

const MAX_TESTS = 200;
const MAX_GATES = 12;
const AT_ONCE = 10; // Hedra allows 15 for a whole account

export const list = query({
  args: { runId: v.id("runs") },
  handler: async (ctx, { runId }) => {
    const actor = await requireActor(ctx, "viewer");
    const run = await getOwned(ctx, actor, runId);
    const [checks, last, answer] = await Promise.all([
      ctx.db.query("checks").withIndex("by_run", (q) => q.eq("runId", runId)).order("desc").take(20),
      ctx.db
        .query("checks")
        .withIndex("by_workflow_and_kind", (q) => q.eq("workflowId", run.workflowId).eq("kind", "grader"))
        .order("desc")
        .first(),
      firstAnswer(ctx, run),
    ]);
    return {
      checks: checks.map(({ _id, kind, name, status, score, tests, offline, error }) => ({ _id, kind, name, status, score, tests, offline, error })),
      graders: featureState(actor.workspace, "checks"),
      hasAnswers: answer !== null,
      lastCode: last?.code ?? null,
    };
  },
});

const firstAnswer = (ctx: QueryCtx, run: Doc<"runs">) =>
  ctx.db
    .query("answers")
    .withIndex("by_run_and_attempt_and_item", (q) => q.eq("runId", run._id).eq("attempt", run.job?.attempt ?? 0))
    .first();

async function start(ctx: MutationCtx, actor: Actor, run: Doc<"runs">, check: Pick<Doc<"checks">, "kind" | "name" | "code" | "minimum" | "partnerKey">) {
  // A check decides whether a run may be promoted. A comparison decides nothing.
  const compares = check.kind === "rented" && run.status === "promoted";
  if (run.status !== "evaluated" && !compares) throw new ConvexError("Only a run that is waiting for a decision can be checked.");
  const id = await ctx.db.insert("checks", {
    workspaceId: actor.workspace._id,
    workflowId: run.workflowId,
    runId: run._id,
    status: "running",
    createdBy: actor.name,
    createdAt: Date.now(),
    ...check,
  });
  // An action that dies says nothing, and a running check blocks promotion.
  await ctx.scheduler.runAfter(15 * 60_000, internal.checks.fail, { id, error: "It did not finish within 15 minutes." });
  await audit(ctx, actor.workspace._id, actor.name, check.kind === "grader" ? "run.check" : "run.compare", `${run.name}: ${check.name}`);
  return id;
}

export const grade = mutation({
  args: { runId: v.id("runs"), name: v.string(), code: v.string(), minimum: v.number() },
  handler: async (ctx, { runId, name: typed, code, minimum }) => {
    const actor = await requireActor(ctx, "admin");
    const run = await getOwned(ctx, actor, runId);
    const name = typed.trim();
    if (!name || name.length > 80) throw new ConvexError("Give the check a name of up to 80 characters.");
    if (!/^def grade\(/m.test(code)) throw new ConvexError("The code needs a function called grade.");
    if (code.length > 20_000) throw new ConvexError("Keep the code under 20,000 characters.");
    if (!(minimum > 0 && minimum <= 1)) throw new ConvexError("Set a score between 1 and 100.");
    if (run.gates.length >= MAX_GATES) throw new ConvexError(`A run can have ${MAX_GATES} gates.`);
    // A check that failed cannot be swapped for an easier one of the same name.
    const others = await ctx.db.query("checks").withIndex("by_run", (q) => q.eq("runId", runId)).take(200);
    if (
      run.gates.some((g) => g.name === name) ||
      others.some((c) => c.kind === "grader" && c.name === name && c.status !== "failed")
    ) {
      throw new ConvexError("This run already has a check with that name.");
    }
    if (!(await firstAnswer(ctx, run))) {
      throw new ConvexError("This run's answers were not sent to Retort. Train again with the current trainer.");
    }
    await spend(ctx, actor.workspace, "checks");
    const id = await start(ctx, actor, run, { kind: "grader", name, code, minimum });
    await ctx.scheduler.runAfter(0, internal.checks.runGrader, { id });
  },
});

export const compare = mutation({
  args: { runId: v.id("runs"), model: v.string(), browser: v.optional(v.string()) },
  handler: async (ctx, { runId, model, browser }) => {
    const actor = await requireActor(ctx, "admin");
    const run = await getOwned(ctx, actor, runId);
    if (!/^[\w./-]{1,128}$/.test(model)) throw new ConvexError("Choose a model.");
    const partnerKey = await spendOwn(ctx, actor.workspace, await callersKey(ctx, actor.workspace, browser));
    const id = await start(ctx, actor, run, { kind: "rented", name: model, partnerKey });
    await ctx.scheduler.runAfter(0, internal.checks.runCompare, { id });
  },
});

/** The Hedra key an admin is about to use. Only its id: an action opens it. */
export const payer = internalQuery({
  args: { browser: v.optional(v.string()) },
  handler: async (ctx, { browser }) => {
    const { workspace } = await requireActor(ctx, "admin");
    const key = await callersKey(ctx, workspace, browser);
    if (!key) throw new ConvexError(NEEDS_KEY);
    return key._id;
  },
});

/** Models to compare with, and the most the comparison would cost. */
export const models = action({
  args: { browser: v.optional(v.string()) },
  handler: async (ctx, { browser }): Promise<{ id: string; input: number; output: number }[]> => {
    const payer: Id<"partnerKeys"> = await ctx.runQuery(internal.checks.payer, { browser });
    try {
      return (await chatModels(await openKey(ctx, payer))).sort((a, b) => a.output - b.output);
    } catch (error) {
      throw new ConvexError(reason(error));
    }
  },
});

export const work = internalQuery({
  args: { id: v.id("checks") },
  handler: async (ctx, { id }) => {
    const check = await ctx.db.get(id);
    const run = check && (await ctx.db.get(check.runId));
    if (!run) return null;
    const rows: Row[] = [];
    if (check.kind === "grader") {
      const answers = await ctx.db
        .query("answers")
        .withIndex("by_run_and_attempt_and_item", (q) => q.eq("runId", run._id).eq("attempt", run.job?.attempt ?? 0))
        .take(MAX_TESTS);
      for (const { itemId, owned } of answers) {
        const item = await ctx.db.get(itemId);
        if (item) rows.push({ question: item.prompt, approved: item.chosen, rented: item.original, owned });
      }
    } else {
      // At most 500 rows, which is what one dataset build holds.
      const items = await ctx.db.query("datasetItems").withIndex("by_dataset", (q) => q.eq("datasetId", run.datasetId)).take(500);
      for (const item of items) {
        if (item.test) rows.push({ question: item.prompt, approved: item.chosen, rented: item.original, owned: "" });
      }
    }
    return { check, rows, compare: run.job?.compare ?? ("whole" as const) };
  },
});

export const runGrader = internalAction({
  args: { id: v.id("checks") },
  handler: async (ctx, { id }) => {
    const job = await ctx.runQuery(internal.checks.work, { id });
    if (!job) return;
    try {
      const { offline, rented, owned } = await runCheck(job.check.code ?? "", job.rows);
      await ctx.runMutation(internal.checks.finish, { id, rented, score: owned, tests: job.rows.length, offline });
    } catch (error) {
      await ctx.runMutation(internal.checks.fail, { id, error: reason(error) });
    }
  },
});

export const runCompare = internalAction({
  args: { id: v.id("checks") },
  handler: async (ctx, { id }) => {
    const job = await ctx.runQuery(internal.checks.work, { id });
    if (!job?.check.partnerKey) return;
    try {
      const key = await openKey(ctx, job.check.partnerKey);
      const scores: number[] = [];
      const queue = [...job.rows];
      let broken = false;
      const worker = async () => {
        for (let row = queue.shift(); row && !broken; row = queue.shift()) {
          try {
            const { text } = await chat(key, {
              model: job.check.name,
              messages: [{ role: "user", content: row.question }],
              max_tokens: 4_096,
            });
            scores.push(scoreAnswer(job.compare, text, row.approved));
          } catch (error) {
            broken = true; // Stops the others from spending more on a lost cause.
            throw error;
          }
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
      await ctx.runMutation(internal.checks.finish, { id, score: mean(scores), tests: scores.length });
    } catch (error) {
      await ctx.runMutation(internal.checks.fail, { id, error: reason(error) });
    }
  },
});

export const finish = internalMutation({
  args: {
    id: v.id("checks"),
    score: v.number(),
    tests: v.number(),
    rented: v.optional(v.number()),
    offline: v.optional(v.boolean()),
  },
  handler: async (ctx, { id, score, tests, rented, offline }) => {
    const check = await ctx.db.get(id);
    const run = check && (await ctx.db.get(check.runId));
    if (!run || check.status !== "running") return;
    if (check.kind === "grader") {
      if (run.status !== "evaluated") {
        await ctx.db.patch(id, { status: "failed", error: "The run was released before this check finished." });
        return;
      }
      // The same rule as the trainer's own gate: beat the target and the rental.
      const minimum = Math.max(check.minimum ?? 1, rented ?? 0);
      await ctx.db.patch(run._id, { gates: [...run.gates, { name: check.name, rented: rented ?? 0, owned: score, minimum }] });
    }
    await ctx.db.patch(id, { status: "done", score, tests, offline });
  },
});

export const fail = internalMutation({
  args: { id: v.id("checks"), error: v.string() },
  handler: async (ctx, { id, error }) => {
    if ((await ctx.db.get(id))?.status === "running") await ctx.db.patch(id, { status: "failed", error });
  },
});
