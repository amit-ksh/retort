import { internalMutation } from "./_generated/server";
import { sha256 } from "./lib/crypto";
import { runPasses } from "./lib/gates";

// Sample data for a fictional insurer. Everything here is invented, and the UI
// labels the workspace as sample data wherever its numbers appear.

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

export const run = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db
      .query("workspaces")
      .withIndex("by_slug", (q) => q.eq("slug", "sample"))
      .unique();
    if (existing) return "Sample workspace already exists.";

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
    return "Sample workspace created.";
  },
});
