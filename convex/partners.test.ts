import rateLimiter from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { harness, readResult } from "./lib/daytona";
import { scoreAnswer } from "./lib/scoring";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const KEY = `rt_${"ab".repeat(24)}`;
const TRAINER = `rt_${"cd".repeat(24)}`;
const HEDRA = "hedra-key-of-company-a";
const BALANCE = { body: { balance: 12.5, spent: null, currency: "USD" } };

type Reply = { status?: number; body: unknown };
type Seen = { method: string; url: string; body: string; auth: string | null };

/** Stands in for every partner. Nothing in these tests reaches the internet. */
function fakePartners(reply: (call: Seen) => Reply | undefined) {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit = {}) => {
    const body = typeof init.body === "string" ? init.body : "";
    const call = { method: init.method ?? "GET", url: String(url), body, auth: new Headers(init.headers).get("Authorization") };
    if (call.url === "https://api.hedra.com/v3/balance") return Response.json(BALANCE.body);
    seen.push(call);
    const answer = reply(call);
    if (!answer) throw new Error(`No fake for ${call.method} ${call.url}`);
    return Response.json(answer.body, { status: answer.status ?? 200 });
  });
  return seen;
}

async function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  const { sha256 } = await import("./lib/crypto");
  const [hash, trainerHash] = await Promise.all([sha256(KEY), sha256(TRAINER)]);
  const ids = await t.run(async (ctx) => {
    const a = await ctx.db.insert("workspaces", { slug: "a", name: "A", externalOrgId: "org_a", isSample: false });
    await ctx.db.insert("workspaces", { slug: "b", name: "B", externalOrgId: "org_b", isSample: false });
    await ctx.db.insert("apiKeys", { workspaceId: a, name: "k", kind: "app", prefix: "rt_ababab", hash, createdAt: 0 });
    await ctx.db.insert("apiKeys", { workspaceId: a, name: "t", kind: "trainer", prefix: "rt_cdcdcd", hash: trainerHash, createdAt: 0 });
    const workflowId = await ctx.db.insert("workflows", { workspaceId: a, slug: "claims", name: "Claims", rentedModel: "big", pending: 0, ready: 0 });
    return { a, workflowId };
  });
  const as = (org: string, role: string) =>
    t.withIdentity({ subject: `${org}-${role}`, org_id: org, role, client_id: "client_test" });
  const post = (path: string, body: unknown, key = KEY) =>
    t.fetch(path, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
  // Two minutes, a second at a time, so that work finishes before its time limit.
  const settle = async () => {
    for (let second = 0; second < 120; second++) {
      await vi.advanceTimersByTimeAsync(1_000);
      await t.finishInProgressScheduledFunctions();
    }
  };

  /** A run with ten held-back questions. The rented model got half, the owned one 9. */
  async function evaluatedRun(extra: object = {}) {
    return await t.run(async (ctx) => {
      const datasetId = await ctx.db.insert("datasets", {
        workspaceId: a, workflowId, version: 1, examples: 10, corrections: 5, preferences: 0, tests: 10,
        models: [], fingerprint: "f", createdBy: "x", createdAt: 0,
      });
      const runId = await ctx.db.insert("runs", {
        workspaceId: a, workflowId, datasetId, name: "claims-v1-sft-1", baseModel: "Qwen/Qwen3-0.6B", method: "sft",
        status: "evaluated", gates: [{ name: "Whole answer correct", rented: 0.5, owned: 0.9, minimum: 0.8 }],
        job: { compare: "whole", target: 0.8, attempt: 2, step: 1, steps: 1 }, createdBy: "x", createdAt: 0, ...extra,
      });
      for (let i = 0; i < 10; i++) {
        const traceId = await ctx.db.insert("traces", {
          workspaceId: a, workflowId, externalId: `t${i}`, input: `q${i}`, output: i < 5 ? "yes" : "no", model: "big",
          route: "rented", latencyMs: 1, costMicros: 0, signal: "none", redactions: 0, status: "accepted", capturedAt: i, datasetId,
        });
        const itemId = await ctx.db.insert("datasetItems", {
          datasetId, traceId, prompt: `q${i}`, chosen: "yes", original: i < 5 ? "yes" : "no", test: true,
        });
        await ctx.db.insert("answers", { runId, attempt: 2, itemId, owned: i < 9 ? "yes" : "no" });
        await ctx.db.insert("answers", { runId, attempt: 1, itemId, owned: "from an older attempt" });
      }
      return runId;
    });
  }
  const { a, workflowId } = ids;
  /** Hedra keys are the customer's own, so a test adds one the way a person does. */
  const connect = () => as("org_a", "admin").action(api.vault.save, { key: HEDRA });
  return { t, as, post, settle, evaluatedRun, connect, a, workflowId };
}

const hedraReply = (content: string) => ({
  body: { choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 1_000, completion_tokens: 100 } },
});
const PRICES = {
  body: { data: [{ id: "big", modality: "text", price_description: "$2.00 per 1M input tokens, $0.03 per 1M cached input tokens, $10.00 per 1M output tokens" }, { id: "pics", modality: "image", price_description: null }] },
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("SAMPLE_MODE", "");
  vi.stubEnv("SAMPLE_ALLOWS", "");
  vi.stubEnv("KEY_SECRET", "s".repeat(64));
  vi.stubEnv("WORKOS_CLIENT_ID", "client_test");
  for (const key of ["ASSEMBLYAI_API_KEY", "DAYTONA_API_KEY"]) vi.stubEnv(key, "");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("who may spend", () => {
  test("a feature is off without its key, and in the public sample unless it is named", async () => {
    const { t, as } = await setup();
    const admin = as("org_a", "admin");
    vi.stubEnv("DAYTONA_API_KEY", "k");
    expect(await admin.query(api.workspace.partners, {})).toEqual({ calls: "no key", checks: "ready" });
    await t.mutation(internal.seed.run, {});
    vi.stubEnv("SAMPLE_MODE", "true");
    expect(await t.query(api.workspace.partners, {})).toEqual({ calls: "no key", checks: "off in the sample" });
    await expect(t.mutation(api.calls.uploadUrl, {})).rejects.toThrow("ASSEMBLYAI_API_KEY, which is not set");
    vi.stubEnv("SAMPLE_ALLOWS", "calls, checks");
    expect(await t.query(api.workspace.partners, {})).toMatchObject({ checks: "ready" });
  });

  test("signed-up workspaces share one daily total, so more accounts do not spend more", async () => {
    vi.stubEnv("ASSEMBLYAI_API_KEY", "x");
    const t = convexTest(schema, modules);
    rateLimiter.register(t);
    const { spend } = await import("./lib/partners");
    const spent: string[] = [];
    for (let n = 0; n < 7; n++) {
      const workspace = await t.run(async (ctx) =>
        (await ctx.db.get(await ctx.db.insert("workspaces", { slug: `w${n}`, name: "W", isSample: false })))!,
      );
      for (let use = 0; use < 41; use++) {
        spent.push(await t.run((ctx) => spend(ctx as never, workspace, "calls").then(() => "ok", (e: Error) => e.message)));
      }
    }
    expect(spent.filter((s) => s === "ok")).toHaveLength(200);
    expect(spent[40]).toContain("This workspace has used today's allowance");
    expect(spent.at(-2)).toContain("Retort has reached today's limit");
  });

  test("the sample has a daily allowance", async () => {
    const { t } = await setup();
    await t.mutation(internal.seed.run, {});
    vi.stubEnv("SAMPLE_MODE", "true");
    vi.stubEnv("SAMPLE_ALLOWS", "checks");
    vi.stubEnv("DAYTONA_API_KEY", "k");
    const { _id: runId } = (await t.query(api.runs.list, {})).find((r) => r.name === "bank-questions-v1-sft-1")!;
    const code = "def grade(q, a, b):\n    return 1";
    for (let i = 0; i < 20; i++) await t.mutation(api.checks.grade, { runId, name: `c${i}`, code, minimum: 0.5 });
    await expect(t.mutation(api.checks.grade, { runId, name: "one more", code, minimum: 0.5 })).rejects.toThrow("today's allowance");
  });
});

describe("a customer's own Hedra key", () => {
  const ANN = "a".repeat(64);
  const BOB = "b".repeat(64);
  const stored = (t: Awaited<ReturnType<typeof setup>>["t"]) => t.run((ctx) => ctx.db.query("partnerKeys").collect());

  test("opens the Hedra features for that team only", async () => {
    fakePartners(() => PRICES);
    const { as, evaluatedRun, connect } = await setup();
    const runId = await evaluatedRun();
    const admin = as("org_a", "admin");
    await expect(admin.mutation(api.checks.compare, { runId, model: "big" })).rejects.toThrow("Add your Hedra key first");
    await expect(admin.action(api.hosting.offers, {})).rejects.toThrow("Add your Hedra key first");
    await expect(as("org_a", "reviewer").action(api.vault.save, { key: HEDRA })).rejects.toThrow("admin role");
    expect(await connect()).toEqual({ usd: 12.5 });
    expect(await as("org_a", "viewer").query(api.vault.mine, {})).toMatchObject({ canChange: false, key: { ending: "ny-a" } });
    expect(await admin.action(api.checks.models, {})).toHaveLength(1);
    await expect(as("org_a", "reviewer").mutation(api.checks.compare, { runId, model: "big" })).rejects.toThrow("admin role");
    // Another company has no key, and cannot reach this one's run.
    expect((await as("org_b", "admin").query(api.vault.mine, {})).key).toBeNull();
    await expect(as("org_b", "admin").action(api.checks.models, {})).rejects.toThrow("Add your Hedra key first");
    await expect(as("org_b", "admin").mutation(api.checks.compare, { runId, model: "big" })).rejects.toThrow("Not found");
  });

  test("is stored encrypted, returned to nobody, and opens only where it was saved", async () => {
    fakePartners(() => PRICES);
    const { t, as, connect } = await setup();
    await connect();
    const [row] = await stored(t);
    const seen = JSON.stringify([row, await as("org_a", "admin").query(api.vault.mine, {}), await as("org_a", "admin").query(api.workspace.auditLog, {})]);
    expect(seen).not.toContain(HEDRA);
    expect(seen).not.toContain(btoa(HEDRA));
    const { unseal } = await import("./lib/vault");
    expect(await unseal(row)).toBe(HEDRA);
    await expect(unseal({ ...row, owner: "someone else" })).rejects.toThrow();
    vi.stubEnv("KEY_SECRET", "t".repeat(64));
    await expect(as("org_a", "admin").action(api.checks.models, {})).rejects.toThrow("can no longer be opened");
    vi.stubEnv("KEY_SECRET", "");
    expect(await as("org_a", "admin").query(api.vault.mine, {})).toMatchObject({ available: false, key: null });
    await expect(connect()).rejects.toThrow("KEY_SECRET is not set");
  });

  test("is refused when Hedra does not know it, and then nothing is stored", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: { code: "UNAUTHENTICATED" } }, { status: 401 }));
    const { t, connect, as } = await setup();
    await expect(connect()).rejects.toThrow("Hedra did not accept the key.");
    await expect(as("org_a", "admin").action(api.vault.save, { key: "short" })).rejects.toThrow("does not look like");
    expect(await stored(t)).toEqual([]);
  });

  test("in the public sample, belongs to one browser", async () => {
    const seen = fakePartners(({ url }) => (url.includes("/models") ? PRICES : hedraReply("from the rental")));
    const { t } = await setup();
    await t.mutation(internal.seed.run, {});
    vi.stubEnv("SAMPLE_MODE", "true");
    await expect(t.action(api.vault.save, { key: HEDRA })).rejects.toThrow("could not be recognised");
    await t.action(api.vault.save, { key: HEDRA, browser: ANN });
    expect((await t.query(api.vault.mine, { browser: ANN })).key).toMatchObject({ ending: "ny-a" });
    for (const browser of [undefined, BOB]) {
      expect((await t.query(api.vault.mine, { browser })).key).toBeNull();
      await expect(t.action(api.checks.models, { browser })).rejects.toThrow("Add your Hedra key first");
      await t.mutation(api.vault.remove, { browser });
    }
    const { _id: runId } = (await t.query(api.runs.list, {})).find((r) => r.name === "bank-questions-v1-sft-1")!;
    await expect(t.mutation(api.checks.compare, { runId, model: "big", browser: BOB })).rejects.toThrow("Add your Hedra key first");
    await t.mutation(api.checks.compare, { runId, model: "big", browser: ANN });
    // What everyone can read says nothing about who pays.
    const open = JSON.stringify([await t.query(api.checks.list, { runId }), await t.query(api.workspace.listKeys, {})]);
    expect(open).not.toMatch(/partnerKey|owner/);

    // The gateway follows the same rule: a key made in Bob's browser cannot spend Ann's credit.
    const ask = (key: string) =>
      t.fetch("/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: "claims-triage", messages: [{ role: "user", content: "Hail" }] }),
      });
    const make = (browser: string) => t.action(api.workspace.createKey, { name: "k", kind: "app", browser });
    seen.length = 0;
    expect((await ask(await make(BOB))).status).toBe(409);
    expect(seen).toEqual([]);
    const res = await ask(await make(ANN));
    expect([res.status, res.headers.get("X-Retort-Route")]).toEqual([200, "rented"]);
    expect(seen[0].auth).toBe(`Key ${HEDRA}`);

    await t.mutation(api.vault.remove, { browser: ANN });
    expect(await stored(t)).toEqual([]);
  });

  test("the nightly reset deletes keys after the GPUs they pay for are stopped", async () => {
    const seen = fakePartners(() => ({ body: { id: "s", status: "stopping", billing: { usd_per_hour: 1 } } }));
    const { t, settle } = await setup();
    await t.mutation(internal.seed.run, {});
    vi.stubEnv("SAMPLE_MODE", "true");
    vi.stubEnv("SAMPLE_RESET", "true");
    await t.action(api.vault.save, { key: HEDRA, browser: ANN });
    const { _id: runId } = (await t.query(api.runs.list, {}))[0];
    await t.run(async (ctx) => {
      const run = (await ctx.db.get(runId))!;
      const partnerKey = (await ctx.db.query("partnerKeys").first())!._id;
      await ctx.db.insert("hosts", {
        workspaceId: run.workspaceId, workflowId: run.workflowId, runId, partnerKey, status: "ready", gpu: "g", usdPerHour: 1, hours: 2,
        sandbox: "sandbox_9", createdBy: "x", createdAt: Date.now(),
      });
    });
    await t.mutation(internal.seed.reset, {});
    expect((await t.query(api.vault.mine, { browser: ANN })).key).toBeNull(); // Gone from the new sample at once
    await settle();
    expect(seen.find((c) => c.url.endsWith("/sandboxes/sandbox_9/stop"))?.auth).toBe(`Key ${HEDRA}`);
    for (let i = 0; i < 5; i++) await settle();
    expect(await stored(t)).toEqual([]);
  });
});

describe("phone calls", () => {
  const recording = (t: Awaited<ReturnType<typeof setup>>["t"], type = "audio/mpeg") =>
    t.run((ctx) => ctx.storage.store(new Blob(["sound"], { type })));
  const files = (t: Awaited<ReturnType<typeof setup>>["t"]) =>
    t.run(async (ctx) => (await ctx.db.system.query("_storage").collect()).length);

  test("become a redacted trace, and no recording is kept anywhere", async () => {
    vi.stubEnv("ASSEMBLYAI_API_KEY", "aai");
    let asked = 0;
    const seen = fakePartners(({ method, url }) => {
      if (url.endsWith("/upload")) return { body: { upload_url: "https://cdn/x" } };
      if (method === "DELETE") return { body: {} };
      if (method === "POST") return { body: { id: "tr_1", status: "queued" } };
      if (asked++ === 0) return { body: { status: "processing" } };
      return {
        body: {
          status: "completed",
          text: "ignored",
          utterances: [
            { speaker: "A", text: "Claims, how can I help?" },
            { speaker: "B", text: "This is [PERSON_NAME], call me on 555-201-3344." },
          ],
        },
      };
    });
    const { t, as, settle, workflowId } = await setup();
    const reviewer = as("org_a", "reviewer");
    const file = await recording(t);
    await expect(as("org_a", "viewer").mutation(api.calls.uploadUrl, {})).rejects.toThrow("reviewer role");
    await expect(as("org_b", "admin").mutation(api.calls.add, { file, workflowId, name: "x" })).rejects.toThrow("Not found");
    expect(await reviewer.mutation(api.calls.add, { file, workflowId, name: "Monday" })).toBeNull();
    expect((await reviewer.query(api.calls.list, {})).calls).toMatchObject([{ name: "Monday", status: "working" }]);
    await settle();

    expect((await reviewer.query(api.calls.list, {})).calls).toMatchObject([{ status: "ready" }]);
    const trace = await t.run((ctx) => ctx.db.query("traces").first());
    expect(trace).toMatchObject({
      input: "Speaker A: Claims, how can I help?\nSpeaker B: This is [PERSON_NAME], call me on [phone].",
      output: "", model: "no model", redactions: 2, status: "pending",
    });
    expect(await files(t)).toBe(0);
    expect(seen.at(-1)).toMatchObject({ method: "DELETE", url: "https://api.assemblyai.com/v2/transcript/tr_1" });
    expect(JSON.parse(seen.find((s) => s.url.endsWith("/transcript"))!.body)).toMatchObject({ redact_pii: true, speaker_labels: true });
    // A call is not a request to a model, so the traffic chart ignores it.
    expect(await t.run((ctx) => ctx.db.query("dailyUsage").first())).toBeNull();
    await expect(reviewer.mutation(api.traces.review, { id: trace!._id, verdict: "accepted" })).rejects.toThrow("no answer to accept");
    await reviewer.mutation(api.traces.review, { id: trace!._id, verdict: "corrected", correction: "Queue: Motor" });
  });

  test("get a first answer from the rented model when Hedra is connected", async () => {
    vi.stubEnv("ASSEMBLYAI_API_KEY", "aai");
    const seen = fakePartners(({ method, url }) => {
      if (url.includes("hedra")) return hedraReply("Queue: Motor");
      if (url.endsWith("/upload")) return { body: { upload_url: "https://cdn/x" } };
      return { body: method === "GET" ? { status: "completed", text: "My car was hit." } : { id: "tr_1" } };
    });
    const { t, as, settle, workflowId, evaluatedRun, connect } = await setup();
    await evaluatedRun();
    await connect();
    await as("org_a", "reviewer").mutation(api.calls.add, { file: await recording(t), workflowId, name: "x" });
    await settle();
    const trace = await t.run((ctx) => ctx.db.query("traces").order("desc").first());
    expect(trace).toMatchObject({ input: "My car was hit.", output: "Queue: Motor", model: "big" });
    const { messages } = JSON.parse(seen.find((s) => s.url.includes("hedra"))!.body);
    expect(messages).toHaveLength(9); // four reviewed examples, then the call
    expect(messages.at(-1)).toEqual({ role: "user", content: "My car was hit." });
  });

  test("a bad file or a refusal says why, and leaves no recording behind", async () => {
    vi.stubEnv("ASSEMBLYAI_API_KEY", "aai");
    fakePartners(() => ({ status: 401, body: { error: "secret detail" } }));
    const { t, as, settle, workflowId } = await setup();
    const reviewer = as("org_a", "reviewer");
    expect(await reviewer.mutation(api.calls.add, { file: await recording(t, "text/html"), workflowId, name: "x" })).toContain("not a recording");
    expect(await files(t)).toBe(0);
    await reviewer.mutation(api.calls.add, { file: await recording(t), workflowId, name: "x" });
    await settle();
    expect((await reviewer.query(api.calls.list, {})).calls).toMatchObject([{ status: "failed", error: "AssemblyAI did not accept the key." }]);
    expect(await files(t)).toBe(0);
  });
});

describe("a customer's own check", () => {
  const code = "def grade(question, answer, approved):\n    return answer == approved";
  const result = (body: object) => ({ body: { exitCode: 0, result: `noise from the check\nretort-result:${JSON.stringify(body)}\n` } });
  const half = [...Array(5).fill(1), ...Array(5).fill(0)];
  const sandbox = (run: () => Reply, create: (call: Seen) => Reply = () => ({ body: box })) =>
    fakePartners((call) => (call.url.endsWith("/code-run") ? run() : call.url.endsWith("/api/sandbox") ? create(call) : { body: box }));
  const box = { id: "sb1", state: "started", toolboxProxyUrl: "https://proxy.test/toolbox" };

  test("becomes a gate that can block promotion", async () => {
    vi.stubEnv("DAYTONA_API_KEY", "day");
    const seen = sandbox(() => result({ offline: true, rented: half, owned: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0] }));
    const { as, settle, evaluatedRun } = await setup();
    const runId = await evaluatedRun();
    const admin = as("org_a", "admin");
    const check = { runId, name: "Tone", code, minimum: 0.3 };
    await expect(as("org_a", "reviewer").mutation(api.checks.grade, check)).rejects.toThrow("admin role");
    await expect(admin.mutation(api.checks.grade, { ...check, code: "print(1)" })).rejects.toThrow("called grade");
    await admin.mutation(api.checks.grade, check);
    await expect(admin.mutation(api.runs.promote, { id: runId })).rejects.toThrow("still running");
    await settle();
    // It passed the minimum someone typed, but not the rented model's score.
    const [run] = await admin.query(api.runs.list, {});
    expect(run).toMatchObject({ passes: false, gates: [{}, { name: "Tone", rented: 0.5, owned: 0.4, minimum: 0.5 }] });
    await expect(admin.mutation(api.runs.promote, { id: runId })).rejects.toThrow("below at least one gate");
    await expect(admin.mutation(api.checks.grade, { ...check, minimum: 0.1 })).rejects.toThrow("already has a check");
    expect((await admin.query(api.checks.list, { runId })).checks).toMatchObject([{ status: "done", offline: true, tests: 10 }]);

    expect(JSON.parse(seen[0].body)).toMatchObject({ networkBlockAll: true, ttlMinutes: 10 });
    expect(seen.at(-1)).toMatchObject({ method: "DELETE", url: "https://app.daytona.io/api/sandbox/sb1" });
    const sent = JSON.parse(seen.find((s) => s.url.endsWith("/code-run"))!.body).code as string;
    expect(sent).not.toContain("day\"");
    const rows = JSON.parse(atob(/json\.loads\(base64\.b64decode\("([^"]+)"/.exec(sent)![1]));
    expect(rows).toHaveLength(10);
    expect(rows.map((r: { owned: string }) => r.owned)).not.toContain("from an older attempt");
  });

  test("reports its own mistakes, and the sandbox is still deleted", async () => {
    vi.stubEnv("DAYTONA_API_KEY", "day");
    const seen = sandbox(() => result({ offline: true, error: "Line 2: NameError: name 'x' is not defined" }));
    const { as, settle, evaluatedRun } = await setup();
    const runId = await evaluatedRun();
    const admin = as("org_a", "admin");
    await admin.mutation(api.checks.grade, { runId, name: "Tone", code, minimum: 0.3 });
    await settle();
    expect((await admin.query(api.checks.list, { runId })).checks).toMatchObject([{ status: "failed", error: "Line 2: NameError: name 'x' is not defined" }]);
    expect((await admin.query(api.runs.list, {}))[0].gates).toHaveLength(1);
    expect(seen.at(-1)!.method).toBe("DELETE");
    // A check that never gave a score can be fixed and tried again.
    await admin.mutation(api.checks.grade, { runId, name: "Tone", code, minimum: 0.3 });
  });

  test("runs under Daytona's own network rules where it allows no others", async () => {
    vi.stubEnv("DAYTONA_API_KEY", "day");
    const seen = sandbox(
      () => result({ offline: false, rented: half, owned: half }),
      ({ body }) => (body.includes("networkBlockAll") ? { status: 403, body: { message: "Network settings cannot be changed" } } : { body: box }),
    );
    const { as, settle, evaluatedRun } = await setup();
    const runId = await evaluatedRun();
    const admin = as("org_a", "admin");
    await admin.mutation(api.checks.grade, { runId, name: "Tone", code, minimum: 0.3 });
    await settle();
    expect((await admin.query(api.checks.list, { runId })).checks).toMatchObject([{ status: "done", offline: false }]);
    expect(seen.filter((s) => s.url.endsWith("/api/sandbox"))).toHaveLength(2);
  });

  test("only a complete, well-formed result counts", () => {
    const line = (body: unknown) => `retort-result:${JSON.stringify(body)}`;
    expect(readResult(line({ offline: true, rented: [0, 1], owned: [1, 1] }), 2)).toEqual({ offline: true, rented: 0.5, owned: 1 });
    expect(() => readResult(line({ offline: true, rented: [0], owned: [1] }), 2)).toThrow("did not score every answer");
    expect(() => readResult(line({ offline: true, rented: [2, 0], owned: [1, 1] }), 2)).toThrow("stopped before");
    expect(() => readResult("killed", 2)).toThrow("stopped before");
    expect(harness(code, [])).not.toContain("def grade"); // carried as data, never pasted in
  });
});

describe("comparing with a rented model", () => {
  test("asks it the held-back questions and scores them the trainer's way", async () => {
    const seen = fakePartners(({ url, body }) => (url.includes("/models") ? PRICES : hedraReply(body.includes("q3") ? "no" : " YES ")));
    const { as, settle, evaluatedRun, connect } = await setup();
    await connect();
    const runId = await evaluatedRun();
    const admin = as("org_a", "admin");
    expect(await admin.action(api.checks.models, {})).toEqual([{ id: "big", input: 2, output: 10 }]);
    await admin.mutation(api.checks.compare, { runId, model: "big" });
    await settle();
    expect((await admin.query(api.checks.list, { runId })).checks).toMatchObject([{ kind: "rented", name: "big", status: "done", score: 0.9, tests: 10 }]);
    // Shown next to the run, but it is not a gate.
    expect((await admin.query(api.runs.list, {}))[0].gates).toHaveLength(1);
    expect(seen.filter((s) => s.url.endsWith("/chat/completions"))).toHaveLength(10);
    // Still open once the run is approved. A check of its own is not, because that would be a gate.
    await admin.mutation(api.runs.promote, { id: runId });
    await admin.mutation(api.checks.compare, { runId, model: "big" });
    vi.stubEnv("DAYTONA_API_KEY", "day");
    await expect(admin.mutation(api.checks.grade, { runId, name: "Late", code: "def grade(q, a, b):\n    return 1", minimum: 0.5 })).rejects.toThrow("waiting for a decision");
    await admin.mutation(api.runs.retire, { id: runId });
    await expect(admin.mutation(api.checks.compare, { runId, model: "big" })).rejects.toThrow("waiting for a decision");
  });

  test("an empty wallet stops it at once, with a clear reason", async () => {
    fakePartners(() => ({ status: 402, body: { error: { code: "INSUFFICIENT_BALANCE" } } }));
    const { as, settle, evaluatedRun, connect } = await setup();
    await connect();
    const runId = await evaluatedRun();
    const admin = as("org_a", "admin");
    await admin.mutation(api.checks.compare, { runId, model: "big" });
    await settle();
    expect((await admin.query(api.checks.list, { runId })).checks).toMatchObject([{ status: "failed", error: "The Hedra account has no credit left." }]);
  });
});

describe("hosting and the gateway", () => {
  const box = (extra: object) => ({
    body: { id: "sandbox_1", status: "creating", billing: { usd_per_hour: 0.89, charged_usd: 0.1 }, ...extra },
  });
  const ask = { model: "claims", messages: [{ role: "system", content: "Be brief." }, { role: "user", content: "Mail jo@example.com" }] };

  async function hosted(ownedReply: () => Reply) {
    let stopped = false;
    const seen = fakePartners(({ method, url }) => {
      if (url.startsWith("https://gpu.test")) return ownedReply();
      if (url.endsWith("/chat/completions")) return hedraReply("from the rental");
      if (url.includes("/models")) return PRICES;
      if (url.endsWith("/stop")) {
        stopped = true;
        return box({ status: "stopping" });
      }
      if (method === "POST") return box({});
      return stopped ? box({ status: "ended" }) : box({ status: "active", internet_url: "https://gpu.test", instances: [{ ready_at: "2026-12-23T00:00:00Z" }] });
    });
    const s = await setup();
    await s.connect();
    const partnerKey = (await s.t.run((ctx) => ctx.db.query("partnerKeys").first()))!._id;
    const adapter = await s.t.run((ctx) => ctx.storage.store(new Blob(["zip"])));
    const runId = await s.evaluatedRun({ adapter, status: "promoted", result: { untrained: 0, tests: 10, weights: `x sha256:${"a".repeat(64)}` } });
    return { ...s, seen, runId, partnerKey };
  }
  const rows = (s: { t: Awaited<ReturnType<typeof setup>>["t"] }) => s.t.run((ctx) => ctx.db.query("hosts").collect());
  const start = (runId: Id<"runs">) => ({ runId, gpu: "rtx4090", hours: 2, usdPerHour: 0.89 });

  /** Storage in tests has no public address, so stand one in and run the action. */
  async function launch(s: Awaited<ReturnType<typeof hosted>>) {
    await s.as("org_a", "admin").mutation(api.hosting.start, start(s.runId));
    await s.t.run(async (ctx) => {
      const host = (await ctx.db.query("hosts").first())!;
      await ctx.db.patch(host._id, { status: "ready", sandbox: "sandbox_1", url: "https://gpu.test" });
    });
  }

  test("only an approved run with shared weights can be hosted, once, by an admin", async () => {
    const s = await hosted(() => hedraReply("x"));
    const admin = s.as("org_a", "admin");
    await expect(s.as("org_a", "reviewer").mutation(api.hosting.start, start(s.runId))).rejects.toThrow("admin role");
    await expect(s.as("org_b", "admin").mutation(api.hosting.start, start(s.runId))).rejects.toThrow("Not found");
    await expect(admin.mutation(api.hosting.start, { ...start(s.runId), hours: 100 })).rejects.toThrow("between 1 and 24");
    await admin.mutation(api.hosting.start, start(s.runId));
    await expect(admin.mutation(api.hosting.start, start(s.runId))).rejects.toThrow("already has a hosted model");
    await admin.mutation(api.runs.retire, { id: s.runId });
    expect(await rows(s)).toMatchObject([{ status: "stopped" }]);
    await expect(admin.mutation(api.hosting.start, start(s.runId))).rejects.toThrow("Promote this run first");
  });

  test("a sandbox is asked for with an end time and a password, and is watched", async () => {
    const s = await hosted(() => hedraReply("x"));
    await s.t.run((ctx) => ctx.db.insert("hosts", {
      workspaceId: s.a, workflowId: s.workflowId, runId: s.runId, partnerKey: s.partnerKey, status: "starting", gpu: "rtx4090", usdPerHour: 0.89, hours: 2,
      sandbox: "sandbox_1", createdBy: "x", createdAt: Date.now(),
    }));
    const [{ _id: id }] = await rows(s);
    await s.t.action(internal.hosting.watch, { id });
    expect(await rows(s)).toMatchObject([{ status: "ready", url: "https://gpu.test", chargedUsd: 0.1 }]);
    await s.as("org_a", "admin").mutation(api.hosting.stop, { id });
    await s.settle();
    expect(s.seen.some((c) => c.url.endsWith("/sandboxes/sandbox_1/stop"))).toBe(true);
    expect(await rows(s)).toMatchObject([{ status: "stopped" }]);
    expect(s.seen.every((c) => c.auth === `Key ${HEDRA}`)).toBe(true);
    // The password never reaches the browser or the database.
    const { serverKey } = await import("./hosting");
    expect(JSON.stringify([await rows(s), await s.as("org_a", "admin").query(api.hosting.list, {})])).not.toContain(await serverKey(id));
  });

  test("the approved model answers, and the call becomes a trace", async () => {
    const s = await hosted(() => hedraReply("from ours"));
    await launch(s);
    const res = await s.post("/v1/chat/completions", ask);
    expect(res.headers.get("X-Retort-Route")).toBe("owned");
    const reply = await res.json();
    expect(reply).toMatchObject({ object: "chat.completion", model: "claims-v1-sft-1", choices: [{ message: { content: "from ours" } }] });
    const { serverKey } = await import("./hosting");
    const call = s.seen.find((c) => c.url === "https://gpu.test/v1/chat/completions")!;
    expect(call.auth).toBe(`Bearer ${await serverKey((await rows(s))[0]._id)}`);
    await vi.advanceTimersByTimeAsync(10);
    await s.t.finishInProgressScheduledFunctions();
    const trace = await s.t.run((ctx) => ctx.db.query("traces").order("desc").first());
    expect(trace).toMatchObject({ externalId: reply.id, route: "owned", input: "Be brief.\n\nMail [email]", output: "from ours" });
    expect(await s.t.run((ctx) => ctx.db.query("dailyUsage").first())).toMatchObject({ owned: 1, rented: 0 });
  });

  test("removing the key stops the GPU it pays for, and only then deletes the key", async () => {
    const s = await hosted(() => hedraReply("x"));
    await launch(s);
    await s.as("org_a", "admin").mutation(api.vault.remove, {});
    expect(await rows(s)).toMatchObject([{ status: "stopped" }]);
    expect((await s.as("org_a", "viewer").query(api.vault.mine, {})).key).toBeNull();
    expect((await s.post("/v1/chat/completions", ask)).status).toBe(409);
    await s.settle();
    expect(s.seen.some((c) => c.url.endsWith("/sandboxes/sandbox_1/stop"))).toBe(true);
    for (let i = 0; i < 5; i++) await s.settle();
    expect(await s.t.run((ctx) => ctx.db.query("partnerKeys").first())).toBeNull();
  });

  test("the rented model steps in when ours fails", async () => {
    const s = await hosted(() => ({ status: 500, body: {} }));
    await launch(s);
    const res = await s.post("/v1/chat/completions", ask);
    expect([res.status, res.headers.get("X-Retort-Route"), res.headers.get("X-Retort-Fallback")]).toEqual([200, "rented", "true"]);
    await vi.advanceTimersByTimeAsync(10);
    await s.t.finishInProgressScheduledFunctions();
    // 1,000 tokens at $2 a million and 100 at $10.
    expect(await s.t.run((ctx) => ctx.db.query("traces").order("desc").first())).toMatchObject({ route: "rented", model: "big", costMicros: 3_000 });
  });

  test("says so when nothing can answer, and refuses what it does not support", async () => {
    const { post } = await setup();
    expect((await post("/v1/chat/completions", ask)).status).toBe(409);
    expect((await post("/v1/chat/completions", { ...ask, model: "nope" })).status).toBe(404);
    expect((await post("/v1/chat/completions", { ...ask, stream: true })).status).toBe(400);
    expect((await post("/v1/chat/completions", ask, TRAINER)).status).toBe(403);
  });
});

test("scores match the trainer's own rules", () => {
  const cases: [Parameters<typeof scoreAnswer>[0], string, string, number][] = [
    ["whole", " Yes,  covered.\n", "yes, covered.", 1],
    ["whole", "Yes", "yes, covered.", 0],
    ["sentence", "Queue: Motor. Reason: a", "Queue: Motor. Reason: b", 1],
    ["sentence", "Queue: Motor\nReason: a", "Queue: Motor.", 1],
    ["sentence", "Pay 2.50 now. Ok", "Pay 2.75 now. Ok", 0],
    ["json", '{"a":1,"b":2}', '{"a":1,"b":3}', 0.5],
    ["json", '{"a":1,"x":1}', '{"a":1}', 0.5],
    ["json", '{"a":null}', '{"b":1}', 0],
    ["json", "{", '{"a":1}', 0],
    ["json", '{"a":{"x":1,"y":2}}', '{"a":{"y":2,"x":1}}', 1],
  ];
  for (const [compare, answer, approved, score] of cases) expect(scoreAnswer(compare, answer, approved)).toBe(score);
});
