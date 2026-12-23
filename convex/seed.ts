import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { isTest } from "./datasets";
import { closeAll } from "./hosting";
import { BANK, BANK_LATENCY_MS, BANK_MISSES, BANK_MODEL, BANK_START, bankPrompt } from "./lib/bank";
import { sha256 } from "./lib/crypto";
import { runPasses } from "./lib/gates";

// Sample data for a fictional insurer. Everything in this file is invented except
// `addBankRun`, and the UI labels the workspace as sample data.

type Case = { in: string; out: string; signal?: "error" | "override" | "low_confidence"; detail?: string; fix?: string };

const FLOWS: {
  slug: string;
  name: string;
  owned?: string;
  volume: number;
  share: (t: number) => number;
  cases: Case[];
}[] = [
  {
    slug: "claims-triage",
    name: "Claims triage",
    owned: "claims-triage-v2-sft-1",
    volume: 820,
    share: (t) => Math.max(0, Math.min(0.86, (t - 0.25) * 1.5)),
    cases: [
      { in: "Water came through the kitchen ceiling after the upstairs bath overflowed. Plaster is down, units are soaked. No one hurt.", out: "Queue: Property, standard. Reason: escape of water, contained, no injury.", signal: "low_confidence", detail: "Confidence 0.52", fix: "Queue: Property, urgent. Reason: escape of water with a ceiling collapse. Send a surveyor before the units are moved." },
      { in: "Rear-ended at a red light on Tuesday. Bumper is cracked. My neck has been stiff since yesterday.", out: "Queue: Motor, standard. Reason: low-speed rear impact, cosmetic damage.", signal: "override", detail: "Changed by a person in your product", fix: "Queue: Motor, injury. Reason: neck stiffness reported after a rear impact. An injury handler must call within one working day." },
      { in: "Laptop stolen from my car overnight. The window was smashed. I have a police reference.", out: "Queue: Contents, standard. Reason: theft from vehicle, forced entry, police reference held." },
      { in: "Storm took four ridge tiles off and rain is getting into the loft.", out: "Queue: Property, urgent. Reason: storm damage with active water ingress." },
      { in: "Dropped my phone in the sink. It will not turn on.", out: "Queue: Gadget, fast track. Reason: accidental liquid damage, single item." },
      { in: "Someone hit my parked car and drove off. There is a dent in the driver's door.", out: "", signal: "error", detail: "Sentry: SchemaError: expected queue, received empty string", fix: "Queue: Motor, standard. Reason: hit while parked, third party unknown. Ask for photos and any camera footage." },
    ],
  },
  {
    slug: "coverage-questions",
    name: "Coverage questions",
    volume: 610,
    share: () => 0,
    cases: [
      { in: "Am I covered if my son drives my car to university? He is 19 and not on the policy.", out: "Yes, occasional drivers are covered under your policy.", signal: "override", detail: "Changed by a person in your product", fix: "No. Your son is not a named driver, so he is not covered to drive. You can add him for the trip or for the full term from your account." },
      { in: "Does home cover include my bike if it is stolen from outside a shop?", out: "Bikes are covered away from home up to 500 when locked to something that cannot be moved. Above that you need the bike added by name." },
      { in: "How long do I have to report a break-in?", out: "Report it to us as soon as you can and within 30 days. Tell the police within 24 hours and keep the reference." },
      { in: "Is my garden wall covered for storm damage?", out: "Garden walls are covered for storm damage.", signal: "low_confidence", detail: "Confidence 0.41", fix: "Garden walls are covered for storm damage only when the house was damaged by the same storm. Fences and gates are not covered." },
      { in: "Can I use my car to deliver takeaways at the weekend?", out: "Not on your current policy. Delivery work needs business use, which you can add from your account." },
    ],
  },
  {
    slug: "document-extraction",
    name: "Document extraction",
    volume: 430,
    share: () => 0,
    cases: [
      { in: "INVOICE 2217. Harrow Plumbing. Strip and replace ceiling, 14.5 hrs at 48.00. Materials 212.40. Total 908.40", out: '{"supplier":"Harrow Plumbing","invoice":"2217","labour":696.00,"materials":212.40,"total":908.40}' },
      { in: "ESTIMATE. Brightway Glass. Supply and fit side window. 185.00 plus tax at 20%. Valid 30 days.", out: '{"supplier":"Brightway Glass","total":185.00}', signal: "override", detail: "Changed by a person in your product", fix: '{"supplier":"Brightway Glass","net":185.00,"tax":37.00,"total":222.00,"type":"estimate"}' },
      { in: "Receipt. Dell Rd Electronics. 1x 14in laptop 749.00. Paid by card.", out: '{"supplier":"Dell Rd Electronics","item":"14in laptop","total":749.00}' },
      { in: "Survey ref K-88. Damp reading 28% north wall, 11% elsewhere. Recommend 3 weeks drying.", out: "{", signal: "error", detail: "Sentry: SyntaxError: unexpected end of JSON input", fix: '{"reference":"K-88","damp":{"north_wall":28,"other":11},"drying_weeks":3}' },
    ],
  },
  {
    slug: "complaint-routing",
    name: "Complaint routing",
    volume: 190,
    share: () => 0,
    cases: [
      { in: "This is the third time I have asked for a call back about my claim. If I hear nothing by Friday I am going to the ombudsman.", out: "Route: Customer service. Priority: normal.", signal: "low_confidence", detail: "Confidence 0.48", fix: "Route: Complaints team. Priority: high. Reason: repeated missed call backs and an ombudsman deadline of Friday." },
      { in: "Your engineer was great but the replacement part is the wrong colour.", out: "Route: Supplier management. Priority: normal. Reason: wrong part supplied." },
      { in: "I was charged twice this month.", out: "Route: Billing. Priority: high. Reason: duplicate payment." },
    ],
  },
];

const gates = (rows: [string, number, number, number][]) =>
  rows.map(([name, rented, owned, minimum]) => ({ name, rented, owned, minimum }));

const findSample = (ctx: MutationCtx) =>
  ctx.db
    .query("workspaces")
    .withIndex("by_slug", (q) => q.eq("slug", "sample"))
    .unique();

export const run = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (await findSample(ctx)) return "Sample workspace already exists.";
    await seed(ctx);
    return "Sample workspace created.";
  },
});

// Visitors act as admin of the sample, so a public site starts it over each
// night. The new one takes its place in the same transaction, then the old one is
// deleted in small steps. Off unless SAMPLE_RESET is "true".
export const reset = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (process.env.SAMPLE_RESET !== "true") return "Off. Set SAMPLE_RESET to true to turn it on.";
    const old = await findSample(ctx);
    if (old?.isSample) {
      const workflows = await ctx.db
        .query("workflows")
        .withIndex("by_workspace_and_slug", (q) => q.eq("workspaceId", old._id))
        .take(100);
      for (const workflow of workflows) await closeAll(ctx, workflow._id); // A rented GPU costs money.
      await ctx.db.patch(old._id, { slug: `sample-until-${Date.now()}` });
      await ctx.scheduler.runAfter(0, internal.seed.sweep, { workspaceId: old._id });
    }
    await seed(ctx);
    return "Sample workspace started over.";
  },
});

// A trace can be 128 KB, and one transaction reads 16 MB at most.
const STEP = 50;

export const sweep = internalMutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, { workspaceId }) => {
    // Only a sample that has already been replaced. Never a customer's workspace.
    const workspace = await ctx.db.get(workspaceId);
    if (!workspace?.isSample || workspace.slug === "sample") return;

    const dataset = await ctx.db
      .query("datasets")
      .withIndex("by_workspace_and_createdAt", (q) => q.eq("workspaceId", workspaceId))
      .first();
    const run = await ctx.db
      .query("runs")
      .withIndex("by_workspace_and_name", (q) => q.eq("workspaceId", workspaceId))
      .first();
    // Keys go first, so nothing new can arrive.
    const batches = [
      () => ctx.db.query("apiKeys").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
      () => ctx.db.query("traces").withIndex("by_workspace_and_externalId", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
      async () =>
        dataset ? ctx.db.query("datasetItems").withIndex("by_dataset", (q) => q.eq("datasetId", dataset._id)).take(STEP) : [],
      async () => (dataset ? [dataset] : []),
      () => ctx.db.query("calls").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
      () => ctx.db.query("checks").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
      () => ctx.db.query("hosts").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
      async () =>
        run
          ? ctx.db.query("answers").withIndex("by_run_and_attempt_and_item", (q) => q.eq("runId", run._id)).take(STEP)
          : [],
      async () => {
        if (run?.adapter) await ctx.storage.delete(run.adapter);
        return run ? [run] : [];
      },
      () => ctx.db.query("sources").withIndex("by_workspace_and_model", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
      () => ctx.db.query("dailyUsage").withIndex("by_workspace_and_day", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
      () => ctx.db.query("workflows").withIndex("by_workspace_and_slug", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
      () => ctx.db.query("auditEvents").withIndex("by_workspace_and_at", (q) => q.eq("workspaceId", workspaceId)).take(STEP),
    ];
    for (const next of batches) {
      const rows = await next();
      if (rows.length === 0) continue;
      for (const row of rows) await ctx.db.delete(row._id);
      await ctx.scheduler.runAfter(0, internal.seed.sweep, { workspaceId });
      return;
    }
    await ctx.db.delete(workspaceId);
  },
});

async function seed(ctx: MutationCtx) {
  const now = Date.now();
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const workspaceId = await ctx.db.insert("workspaces", {
    slug: "sample",
    name: "Northgate Mutual",
    isSample: true,
  });
  const log = (at: number, actor: string, action: string, target: string) =>
    ctx.db.insert("auditEvents", { workspaceId, actor, action, target, at });

  await ctx.db.insert("sources", {
    workspaceId,
    model: "deepseek-v4.1-flash",
    mayTrain: true,
    decidedBy: "Marcus O.",
    decidedAt: now - 20 * DAY,
  });
  await log(now - 20 * DAY, "Marcus O.", "source.clear", "deepseek-v4.1-flash");

  for (const [f, flow] of FLOWS.entries()) {
    const workflowId = await ctx.db.insert("workflows", {
      workspaceId,
      slug: flow.slug,
      name: flow.name,
      rentedModel: "deepseek-v4.1-flash",
      ownedModel: flow.owned,
      pending: 0,
      ready: 0,
    });

    for (let i = 0; i < 30; i++) {
      const t = i / 29;
      const at = now - (29 - i) * DAY;
      const weekend = [0, 6].includes(new Date(at).getUTCDay());
      const wobble = 1 + 0.09 * Math.sin(i * 2.3 + f * 1.7);
      const total = Math.round(flow.volume * wobble * (weekend ? 0.58 : 1));
      const owned = Math.round(total * flow.share(t));
      await ctx.db.insert("dailyUsage", {
        workspaceId,
        workflowId,
        day: new Date(at).toISOString().slice(0, 10),
        rented: total - owned,
        owned,
        costMicros: (total - owned) * 1900 + owned * 240,
      });
    }

    // Two finished dataset versions for claims triage, one for extraction.
    const versions = flow.slug === "claims-triage" ? 2 : flow.slug === "document-extraction" ? 1 : 0;
    let traceNo = 0;
    const addTrace = (c: Case, hoursAgo: number, extra: object) =>
      ctx.db.insert("traces", {
        workspaceId,
        workflowId,
        externalId: `${flow.slug}-${String(1000 + traceNo++)}`,
        input: c.in,
        output: c.out,
        model: "deepseek-v4.1-flash",
        route: "rented",
        latencyMs: 640 + ((traceNo * 137) % 900),
        costMicros: 1500 + ((traceNo * 71) % 800),
        signal: c.signal ?? "none",
        signalDetail: c.detail,
        redactions: 0,
        status: "pending",
        capturedAt: now - hoursAgo * HOUR,
        ...extra,
      });

    for (let version = 1; version <= versions; version++) {
      const createdAt = now - (versions - version + 1) * 8 * DAY;
      const items = flow.cases;
      const datasetId = await ctx.db.insert("datasets", {
        workspaceId,
        workflowId,
        version,
        examples: items.length,
        corrections: items.filter((c) => c.fix).length,
        preferences: items.filter((c) => c.fix).length,
        tests: 0,
        models: ["deepseek-v4.1-flash"],
        fingerprint: await sha256(`sample ${flow.slug} ${version}`),
        createdBy: "Priya N.",
        createdAt,
      });
      for (const c of items) {
        const traceId = await addTrace(c, (now - createdAt) / HOUR + 5, {
          status: c.fix ? "corrected" : "accepted",
          correction: c.fix,
          reviewedBy: "Priya N.",
          reviewedAt: createdAt - HOUR,
          datasetId,
        });
        await ctx.db.insert("datasetItems", {
          datasetId,
          traceId,
          prompt: c.in,
          chosen: c.fix ?? c.out,
          rejected: c.fix ? c.out : undefined,
          original: c.out,
          test: false,
        });
      }
      await log(createdAt, "Priya N.", "dataset.build", `${flow.slug} v${version}`);

      const scored =
        flow.slug === "document-extraction"
          ? gates([["Field accuracy", 0.94, 0.96, 0.94], ["Valid JSON", 0.981, 0.998, 0.99], ["Totals add up", 0.95, 0.91, 0.95]])
          : version === 1
            ? gates([["Correct queue", 0.91, 0.88, 0.91], ["Injury never missed", 0.985, 0.962, 0.985], ["Valid format", 0.99, 0.997, 0.99]])
            : gates([["Correct queue", 0.91, 0.94, 0.91], ["Injury never missed", 0.985, 0.991, 0.985], ["Valid format", 0.99, 0.999, 0.99]]);
      const promoted = runPasses(scored);
      const name = `${flow.slug}-v${version}-sft-1`;
      await ctx.db.insert("runs", {
        workspaceId,
        workflowId,
        datasetId,
        name,
        baseModel: "Qwen3-4B",
        method: "sft",
        status: promoted ? "promoted" : "evaluated",
        gates: scored,
        createdBy: "Marcus O.",
        createdAt: createdAt + 3 * HOUR,
      });
      await log(createdAt + 3 * HOUR, "Marcus O.", "run.create", name);
      await log(createdAt + 9 * HOUR, "Key rt_a41c07", "run.evaluate", name);
      if (promoted) await log(createdAt + 11 * HOUR, "Marcus O.", "run.promote", name);
    }

    // Fresh traces: most wait for review, the last couple are already reviewed.
    let pending = 0;
    let ready = 0;
    for (const [i, c] of flow.cases.entries()) {
      const reviewed = i >= flow.cases.length - (f === 0 ? 1 : 2) && !!c.out && c.out !== "{";
      if (reviewed) ready++;
      else pending++;
      await addTrace(
        c,
        0.4 + i * 1.7 + f * 0.6,
        reviewed ? { status: "accepted", reviewedBy: "Priya N.", reviewedAt: now - HOUR } : {},
      );
    }
    await ctx.db.patch(workflowId, { pending, ready });
  }
  await addBankRun(ctx, workspaceId);
}

// The one real run in the sample, copied row for row from the workspace that
// trained it, with its real times and scores. These questions were not live
// traffic, so they stay out of the requests-per-day chart.
async function addBankRun(ctx: MutationCtx, workspaceId: Id<"workspaces">) {
  const app = "Key rt_edc3ea";
  const trainer = "Key rt_951d91";
  const visitor = "Sample visitor";
  const run = "bank-questions-v1-sft-1";
  const log = (at: number, actor: string, action: string, target: string) =>
    ctx.db.insert("auditEvents", { workspaceId, actor, action, target, at });

  const clearedAt = Date.parse("2026-12-23T10:59:35.687Z");
  const builtAt = Date.parse("2026-12-23T10:59:35.763Z");
  const plannedAt = Date.parse("2026-12-23T10:59:36.550Z");
  await log(Date.parse("2026-12-23T10:47:05.963Z"), visitor, "key.create", "rt_edc3ea");
  await log(Date.parse("2026-12-23T10:47:06.031Z"), visitor, "key.create", "rt_951d91");
  await ctx.db.insert("sources", {
    workspaceId,
    model: BANK_MODEL,
    mayTrain: true,
    decidedBy: visitor,
    decidedAt: clearedAt,
  });
  await log(clearedAt, visitor, "source.clear", BANK_MODEL);

  const workflowId = await ctx.db.insert("workflows", {
    workspaceId,
    slug: "bank-questions",
    name: "Bank questions",
    rentedModel: BANK_MODEL,
    pending: 0,
    ready: 0,
  });
  const rows = await Promise.all(
    BANK.map(async ([message, topic, answer, captured, reviewed], n) => {
      const prompt = bankPrompt(message);
      return {
        id: `banking77-${String(n).padStart(3, "0")}`,
        prompt,
        chosen: topic,
        trained: BANK_MISSES[n] ?? topic,
        rejected: topic === answer ? undefined : answer,
        original: answer,
        test: await isTest(prompt),
        capturedAt: BANK_START + captured,
        reviewedAt: BANK_START + reviewed,
      };
    }),
  );
  // A build takes corrected answers first, then accepted ones.
  const items = [...rows.filter((r) => r.rejected !== undefined), ...rows.filter((r) => r.rejected === undefined)];
  const corrections = rows.filter((r) => r.rejected !== undefined).length;
  const tests = rows.filter((r) => r.test).length;
  const datasetId = await ctx.db.insert("datasets", {
    workspaceId,
    workflowId,
    version: 1,
    examples: rows.length,
    corrections,
    preferences: corrections,
    tests,
    models: [BANK_MODEL],
    fingerprint: await sha256(JSON.stringify(items.map((i) => [i.prompt, i.chosen, i.rejected ?? null]))),
    createdBy: visitor,
    createdAt: builtAt,
  });
  const answers: { itemId: Id<"datasetItems">; owned: string }[] = [];
  for (const { id, prompt, chosen, trained, rejected, original, test, capturedAt, reviewedAt } of items) {
    const corrected = rejected !== undefined;
    const traceId = await ctx.db.insert("traces", {
      workspaceId,
      workflowId,
      externalId: id,
      input: prompt,
      output: original,
      model: BANK_MODEL,
      route: "rented",
      latencyMs: BANK_LATENCY_MS,
      costMicros: 0,
      signal: corrected ? "override" : "none",
      signalDetail: corrected ? "Changed by a person in your product" : undefined,
      redactions: 0,
      status: corrected ? "corrected" : "accepted",
      correction: corrected ? chosen : undefined,
      reviewedBy: app,
      reviewedAt,
      datasetId,
      capturedAt,
    });
    const itemId = await ctx.db.insert("datasetItems", { datasetId, traceId, prompt, chosen, rejected, original, test });
    if (test) answers.push({ itemId, owned: trained });
    await log(reviewedAt, app, "trace.override", id);
  }
  await log(builtAt, visitor, "dataset.build", "bank-questions v1");

  const runId = await ctx.db.insert("runs", {
    workspaceId,
    workflowId,
    datasetId,
    name: run,
    baseModel: BANK_MODEL,
    method: "sft",
    status: "evaluated",
    gates: gates([["Whole answer correct", 0.29, 0.9, 0.9]]),
    job: { compare: "whole", target: 0.9, attempt: 1, step: 150, steps: 150 },
    result: {
      untrained: 0.29,
      tests,
      weights: `${run}/1 sha256:64a8e45c53fe1d468911faa6580dee1daccf2643781d89a6a9bdd5a656c12f15`,
    },
    createdBy: visitor,
    createdAt: plannedAt,
  });
  for (const answer of answers) await ctx.db.insert("answers", { runId, attempt: 1, ...answer });
  await log(plannedAt, visitor, "run.create", run);
  await log(Date.parse("2026-12-23T10:59:36.609Z"), visitor, "run.train", run);
  await log(Date.parse("2026-12-23T11:02:09.941Z"), trainer, "run.start", run);
  await log(Date.parse("2026-12-23T12:46:36.821Z"), trainer, "run.evaluate", run);
}
