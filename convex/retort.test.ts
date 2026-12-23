import rateLimiter from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { BANK_FINGERPRINT } from "./lib/bank";
import { redact } from "./lib/redact";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const KEY = `rt_${"ab".repeat(24)}`;
const TRAINER = `rt_${"cd".repeat(24)}`;

async function setup() {
  const t = convexTest(schema, modules);
  rateLimiter.register(t);
  const { sha256 } = await import("./lib/crypto");
  const hash = await sha256(KEY);
  const trainerHash = await sha256(TRAINER);
  const ids = await t.run(async (ctx) => {
    const a = await ctx.db.insert("workspaces", { slug: "a", name: "A", externalOrgId: "org_a", isSample: false });
    const b = await ctx.db.insert("workspaces", { slug: "b", name: "B", externalOrgId: "org_b", isSample: false });
    await ctx.db.insert("apiKeys", { workspaceId: a, name: "k", kind: "app", prefix: "rt_ababab", hash, createdAt: 0 });
    await ctx.db.insert("apiKeys", { workspaceId: a, name: "t", kind: "trainer", prefix: "rt_cdcdcd", hash: trainerHash, createdAt: 0 });
    return { a, b };
  });
  const as = (org: string, role: string) =>
    t.withIdentity({ subject: `${org}-${role}`, org_id: org, role, client_id: "client_test" });
  const post = (path: string, body: unknown, key = KEY) =>
    t.fetch(path, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
  return { t, as, post, ...ids };
}

const trace = (id: string, extra = {}) => ({
  id, workflow: "claims", input: "in", output: "out", model: "m", ...extra,
});
const page = { numItems: 50, cursor: null };

beforeEach(() => {
  vi.stubEnv("SAMPLE_MODE", "");
  vi.stubEnv("WORKOS_CLIENT_ID", "client_test");
});
afterEach(() => vi.unstubAllEnvs());

describe("access", () => {
  test("another workspace cannot see, review or export a trace", async () => {
    const { as, post } = await setup();
    expect((await post("/v1/traces", trace("1"))).status).toBe(201);
    const mine = await as("org_a", "admin").query(api.traces.list, { status: "pending", paginationOpts: page });
    expect(mine.page).toHaveLength(1);
    const { _id: id, workflowId } = mine.page[0];

    const other = as("org_b", "admin");
    expect((await other.query(api.traces.list, { status: "pending", paginationOpts: page })).page).toHaveLength(0);
    await expect(other.query(api.traces.list, { status: "pending", workflowId, paginationOpts: page })).rejects.toThrow("Not found");
    await expect(other.mutation(api.traces.review, { id, verdict: "accepted" })).rejects.toThrow("Not found");
    await expect(other.mutation(api.datasets.build, { workflowId })).rejects.toThrow("Not found");
  });

  test("roles are enforced, and unknown roles get the least access", async () => {
    const { as, post } = await setup();
    await post("/v1/traces", trace("1"));
    const viewer = as("org_a", "viewer");
    const id = (await viewer.query(api.traces.list, { status: "pending", paginationOpts: page })).page[0]._id;
    await expect(viewer.mutation(api.traces.review, { id, verdict: "accepted" })).rejects.toThrow("reviewer role");
    await expect(as("org_a", "owner").mutation(api.traces.review, { id, verdict: "accepted" })).rejects.toThrow("reviewer role");
    await expect(as("org_a", "reviewer").action(api.workspace.createKey, { name: "x", kind: "app" })).rejects.toThrow("admin role");
  });

  test("signed-out visitors get the sample workspace only when it is switched on", async () => {
    const { t } = await setup();
    await t.mutation(internal.seed.run, {});
    await expect(t.query(api.workspace.overview, {})).rejects.toThrow("Sign in");
    vi.stubEnv("SAMPLE_MODE", "true");
    expect((await t.query(api.workspace.overview, {})).workspace.isSample).toBe(true);
  });
});

describe("sign-in", () => {
  // A small WorkOS: one person, no organizations until one is created.
  function fakeWorkOS() {
    vi.stubEnv("WORKOS_API_KEY", "sk_test");
    const orgs: string[] = [];
    const roles = ["member"];
    const members: { organization_id: string; role_slug: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      const body = init.body ? JSON.parse(String(init.body)) : null;
      const reply = () => {
        if (path === "/authorization/roles") {
          if (body) roles.push(body.slug);
          return { data: roles.map((slug) => ({ slug })) };
        }
        if (path === "/user_management/organization_memberships") {
          if (body) members.push(body);
          return { data: members };
        }
        if (path === "/organizations") return { id: `org_${orgs.push(body.name)}`, name: body.name };
        if (path.startsWith("/organizations/")) return { id: path.slice(15), name: orgs[0] };
        if (path === "/user_management/users/user_1") return { email: "a@b.c", first_name: "Ada", last_name: null };
      };
      const answer = reply();
      return Response.json(answer ?? {}, { status: answer ? 200 : 404 });
    });
    return { orgs, roles, members };
  }
  afterEach(() => vi.unstubAllGlobals());

  test("a new person creates one workspace, becomes its admin, and is named by WorkOS", async () => {
    const fake = fakeWorkOS();
    const t = convexTest(schema, modules);
    const me = t.withIdentity({ subject: "user_1", client_id: "client_test", name: "Someone Else" });
    expect(await me.query(api.account.current, {})).toEqual({ state: "new", orgId: null });
    expect(await me.action(api.account.open, {})).toEqual({ next: "name" });
    await expect(me.action(api.account.createWorkspace, { name: "  " })).rejects.toThrow("name");
    expect(await me.action(api.account.createWorkspace, { name: "Acme" })).toBe("org_1");
    expect(await me.action(api.account.createWorkspace, { name: "Acme again" })).toBe("org_1");
    expect(fake.orgs).toEqual(["Acme"]);
    expect(fake.roles).toEqual(["member", "admin", "reviewer"]);
    expect(fake.members[0].role_slug).toBe("admin");
    expect(await me.action(api.account.open, {})).toEqual({ next: "switch", orgId: "org_1" });

    const inside = t.withIdentity({ subject: "user_1", client_id: "client_test", name: "Someone Else", org_id: "org_1", role: "admin" });
    await expect(inside.query(api.workspace.overview, {})).rejects.toThrow("Sign in");
    expect(await inside.action(api.account.open, {})).toEqual({ next: "ready" });
    expect(await inside.query(api.account.current, {})).toEqual({ state: "ready" });
    const view = await inside.query(api.workspace.overview, {});
    expect(view.workspace).toEqual({ name: "Acme", isSample: false, resets: false });
    expect(view.actor).toEqual({ name: "Ada", role: "admin" });
    expect((await inside.query(api.workspace.auditLog, {}))[0]).toMatchObject({ actor: "Ada", action: "workspace.create" });
  });

  test("signed-in people never fall back to the sample, and signed-out ones cannot create", async () => {
    fakeWorkOS();
    vi.stubEnv("SAMPLE_MODE", "true");
    const t = convexTest(schema, modules);
    await t.mutation(internal.seed.run, {});
    expect(await t.query(api.account.current, {})).toEqual({ state: "sample" });
    await expect(t.action(api.account.createWorkspace, { name: "x" })).rejects.toThrow("Sign in");
    await expect(t.withIdentity({ subject: "user_1", client_id: "client_test" }).query(api.workspace.overview, {})).rejects.toThrow("Sign in");
    vi.stubEnv("SAMPLE_MODE", "");
    expect(await t.query(api.account.current, {})).toEqual({ state: "signed-out" });
  });

  test("refuses a WorkOS token that was issued to another app", async () => {
    const { t } = await setup();
    vi.stubEnv("SAMPLE_MODE", "true");
    for (const client_id of ["client_other", undefined]) {
      const other = t.withIdentity({ subject: "user_1", org_id: "org_a", role: "admin", client_id });
      expect(await other.query(api.account.current, {})).toEqual({ state: "refused" });
      await expect(other.query(api.workspace.overview, {})).rejects.toThrow("another app");
      await expect(other.action(api.account.open, {})).rejects.toThrow("another app");
    }
  });
});

describe("ingest", () => {
  test("rejects bad keys and bad bodies, and ignores a repeated id", async () => {
    const { post } = await setup();
    expect((await post("/v1/traces", trace("1"), "nope")).status).toBe(401);
    expect((await post("/v1/traces", trace("1"), `rt_${"00".repeat(24)}`)).status).toBe(401);
    expect((await post("/v1/traces", { id: "1" })).status).toBe(400);
    expect((await post("/v1/traces", trace("1"))).status).toBe(201);
    expect((await post("/v1/traces", trace("1"))).status).toBe(200);
  });

  test("a revoked key stops working", async () => {
    const { t, post, as } = await setup();
    const id = await t.run(async (ctx) => (await ctx.db.query("apiKeys").first())!._id);
    await as("org_a", "admin").mutation(api.workspace.revokeKey, { id });
    expect((await post("/v1/traces", trace("1"))).status).toBe(401);
  });

  test("identifiers are removed before storage", async () => {
    const { t, post } = await setup();
    await post("/v1/traces", trace("1", { input: "Mail jo@example.com or 555-201-3344" }));
    const row = await t.run((ctx) => ctx.db.query("traces").first());
    expect(row).toMatchObject({ input: "Mail [email] or [phone]", redactions: 2 });
  });

  test("a Sentry error attaches only with a valid signature", async () => {
    const { t, post } = await setup();
    await post("/v1/traces", trace("1"));
    vi.stubEnv("SENTRY_CLIENT_SECRET", "shh");
    vi.stubEnv("SENTRY_WORKSPACE_SLUG", "a");
    const body = JSON.stringify({ data: { event: { title: "SchemaError", tags: [["retort.trace_id", "1"]] } } });
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("shh"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const send = (s: string) => t.fetch("/webhooks/sentry", { method: "POST", headers: { "sentry-hook-signature": s }, body });
    expect((await send("0".repeat(64))).status).toBe(401);
    expect(await (await send(sig)).json()).toEqual({ matched: true });
    const row = await t.run((ctx) => ctx.db.query("traces").first());
    expect(row).toMatchObject({ signal: "error", signalDetail: "Sentry: SchemaError" });
  });
});

test("redaction leaves ordinary numbers alone", () => {
  expect(redact("Card 4242 4242 4242 4242, ref 1234567890123456, SSN 123-45-6789")).toEqual({
    text: "Card [card], ref 1234567890123456, SSN [ssn]",
    count: 2,
  });
});

type As = Awaited<ReturnType<typeof setup>>["as"];
async function clear(as: As, model: string, mayTrain = true) {
  const admin = as("org_a", "admin");
  const source = (await admin.query(api.sources.list, {})).find((s) => s.model === model)!;
  await admin.mutation(api.sources.decide, { id: source._id, mayTrain });
}

test("a model's answers stay out of training until an admin clears it", async () => {
  const { t, post, as } = await setup();
  const admin = as("org_a", "admin");
  for (const id of ["1", "2"]) await post("/v1/traces", trace(id, { model: "strict" }));
  const traces = (await admin.query(api.traces.list, { status: "pending", paginationOpts: page })).page;
  const { workflowId } = traces[0];
  await admin.mutation(api.traces.review, { id: traces[0]._id, verdict: "accepted" });
  await expect(admin.mutation(api.datasets.build, { workflowId })).rejects.toThrow("strict, which is not cleared");

  // A person's own answer is fine, but the rejected one it replaced is not.
  await admin.mutation(api.traces.review, { id: traces[1]._id, verdict: "corrected", correction: "mine" });
  const id = await admin.mutation(api.datasets.build, { workflowId });
  const items = await t.run((ctx) => ctx.db.query("datasetItems").collect());
  expect(items).toMatchObject([{ chosen: "mine", original: "out" }]);
  expect(items[0].rejected).toBeUndefined();
  expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({ examples: 1, corrections: 1, preferences: 0, models: [] });

  await expect(as("org_a", "reviewer").mutation(api.sources.decide, { id: (await admin.query(api.sources.list, {}))[0]._id, mayTrain: true })).rejects.toThrow("admin role");
  await clear(as, "strict");
  const second = await admin.mutation(api.datasets.build, { workflowId });
  await admin.mutation(api.datasets.exportJsonl, { id: second, format: "sft" });
  await clear(as, "strict", false);
  await expect(admin.mutation(api.datasets.exportJsonl, { id: second, format: "sft" })).rejects.toThrow("may not be used");
});

test("training: queue, claim, report, take over, finish", async () => {
  const { t, post, as } = await setup();
  const admin = as("org_a", "admin");
  const call = async (path: string, body: object, key = TRAINER) => {
    const res = await post(`/v1/jobs/${path}`, body, key);
    return { status: res.status, body: res.status === 200 ? await res.json() : null };
  };
  for (let i = 0; i < 80; i++) {
    await post("/v1/traces", trace(`${i}`, { input: `question ${i}` }));
    await post("/v1/overrides", { id: `${i}`, correction: `answer ${i}` });
  }
  const { workflows } = await admin.query(api.workspace.overview, {});
  const datasetId = await admin.mutation(api.datasets.build, { workflowId: workflows[0]._id });
  await admin.mutation(api.runs.create, { datasetId, baseModel: "tiny", method: "sft" });
  const get = async () => (await admin.query(api.runs.list, {}))[0];
  const { _id: id, name: run, tests } = await get();
  const start = { id, compare: "whole" as const, target: 0.9 };

  expect((await call("claim", {})).status).toBe(204);
  await expect(as("org_a", "reviewer").mutation(api.runs.train, start)).rejects.toThrow("admin role");
  await expect(as("org_b", "admin").mutation(api.runs.train, start)).rejects.toThrow("Not found");
  await admin.mutation(api.runs.train, start);
  await expect(admin.mutation(api.runs.train, start)).rejects.toThrow("already started");
  expect((await call("claim", {}, KEY)).status).toBe(403);
  expect((await call("claim", {})).body).toEqual({ run, attempt: 1, baseModel: "tiny", method: "sft", compare: "whole" });
  expect((await call("claim", {})).status).toBe(204);

  const rows = [];
  let cursor = null;
  do {
    const { body } = await call("examples", { run, attempt: 1, cursor });
    rows.push(...body.examples);
    cursor = body.cursor;
  } while (cursor);
  expect(rows).toHaveLength(80);
  expect(rows.filter((r) => r.test)).toHaveLength(tests);
  // What the rented model said never travels with a training example.
  expect(rows.every((r) => r.test === "original" in r && !("rejected" in r))).toBe(true);
  expect((await call("examples", { run, attempt: 1, cursor: null }, KEY)).status).toBe(403);

  expect((await call("progress", { run, attempt: 1, step: 3, steps: 9 })).status).toBe(200);
  expect(await get()).toMatchObject({ status: "training", job: { step: 3, steps: 9 } });

  // A trainer that goes quiet loses the run to the next one that asks.
  await t.run((ctx) => ctx.db.patch(id, { heardAt: Date.now() - 11 * 60_000 }));
  expect((await call("claim", {})).body.attempt).toBe(2);
  expect((await call("progress", { run, attempt: 1, step: 4, steps: 9 })).status).toBe(410);

  await admin.mutation(api.runs.cancel, { id });
  expect((await call("progress", { run, attempt: 2, step: 4, steps: 9 })).status).toBe(410);
  await admin.mutation(api.runs.train, start);
  await call("claim", {});
  expect((await call("fail", { run, attempt: 3, error: "Out of memory" })).status).toBe(200);
  expect(await get()).toMatchObject({ status: "failed", job: { error: "Out of memory" } });

  await admin.mutation(api.runs.train, start);
  await call("claim", {});
  const scores = { run, attempt: 4, rented: 0.94, owned: 0.92, untrained: 0.1, weights: "out/x sha256:1" };
  expect((await call("finish", { ...scores, attempt: 3 })).status).toBe(410);
  expect((await call("finish", scores)).status).toBe(200);
  // It beat the target but not the rented model, so the bar is the higher one.
  expect(await get()).toMatchObject({ status: "evaluated", passes: false, gates: [{ minimum: 0.94 }], result: { untrained: 0.1, tests } });
});

test("training refuses a dataset too small to test", async () => {
  const { post, as } = await setup();
  const admin = as("org_a", "admin");
  await post("/v1/traces", trace("1"));
  await post("/v1/overrides", { id: "1", correction: "better" });
  const { workflows } = await admin.query(api.workspace.overview, {});
  const datasetId = await admin.mutation(api.datasets.build, { workflowId: workflows[0]._id });
  await admin.mutation(api.runs.create, { datasetId, baseModel: "tiny", method: "sft" });
  const id = (await admin.query(api.runs.list, {}))[0]._id;
  await expect(admin.mutation(api.runs.train, { id, compare: "whole", target: 0.9 })).rejects.toThrow("test questions");
});

test("sending back the same answer accepts it instead of correcting it", async () => {
  const { t, post, as } = await setup();
  await post("/v1/traces", trace("1"));
  expect((await post("/v1/overrides", { id: "1", correction: " out " })).status).toBe(200);
  expect(await t.run((ctx) => ctx.db.query("traces").first())).toMatchObject({ status: "accepted", signal: "none" });
  const { workflows } = await as("org_a", "admin").query(api.workspace.overview, {});
  expect(workflows[0]).toMatchObject({ pending: 0, ready: 1 });
});

test("a flood from one workspace is turned away", async () => {
  const { t, post } = await setup();
  await t.run(async (ctx) => {
    const { limits } = await import("./lib/limits");
    const key = (await ctx.db.query("apiKeys").first())!;
    await limits.limit(ctx, "app", { key: key.workspaceId, count: 1_200 });
  });
  expect((await post("/v1/traces", trace("1"))).status).toBe(429);
});

test("the whole loop: capture, correct, build, evaluate, promote", async () => {
  const { t, post, as } = await setup();
  const admin = as("org_a", "admin");
  for (const id of ["1", "2", "3"]) await post("/v1/traces", trace(id));
  expect((await post("/v1/overrides", { id: "1", correction: "better" })).status).toBe(200);

  const pending = (await admin.query(api.traces.list, { status: "pending", paginationOpts: page })).page;
  expect(pending).toHaveLength(2);
  const [x, y] = pending;
  await expect(admin.mutation(api.traces.review, { id: x._id, verdict: "corrected", correction: "out" })).rejects.toThrow("matches the original");
  await admin.mutation(api.traces.review, { id: x._id, verdict: "accepted" });
  await admin.mutation(api.traces.review, { id: y._id, verdict: "discarded" });
  const flow = async () => (await admin.query(api.workspace.overview, {})).workflows[0];
  expect(await flow()).toMatchObject({ pending: 0, ready: 2, rented: 3 });

  await clear(as, "m");
  const datasetId = await admin.mutation(api.datasets.build, { workflowId: x.workflowId });
  expect(await flow()).toMatchObject({ ready: 0 });
  await expect(admin.mutation(api.datasets.build, { workflowId: x.workflowId })).rejects.toThrow("Review some traces");
  await expect(admin.mutation(api.traces.review, { id: x._id, verdict: "discarded" })).rejects.toThrow("already in a dataset");

  const sft = await admin.mutation(api.datasets.exportJsonl, { id: datasetId, format: "sft" });
  expect(sft.content.trim().split("\n").map((l) => JSON.parse(l).messages[1].content)).toEqual(["better", "out"]);
  const dpo = await admin.mutation(api.datasets.exportJsonl, { id: datasetId, format: "dpo" });
  expect(JSON.parse(dpo.content)).toMatchObject({ chosen: [{ content: "better" }], rejected: [{ content: "out" }] });

  const run = await admin.mutation(api.runs.create, { datasetId, baseModel: "Qwen3-4B", method: "sft" });
  const id = await t.run(async (ctx) => (await ctx.db.query("runs").first())!._id);
  await expect(admin.mutation(api.runs.promote, { id })).rejects.toThrow("Only an evaluated run");
  const gate = (owned: number) => ({ run, gates: [{ name: "g", rented: 0.9, owned, minimum: 0.9 }] });
  expect((await post("/v1/evaluations", gate(0.95))).status).toBe(403);
  await post("/v1/evaluations", gate(0.8), TRAINER);
  await expect(admin.mutation(api.runs.promote, { id })).rejects.toThrow("below at least one gate");
  await post("/v1/evaluations", gate(0.95), TRAINER);
  await admin.mutation(api.runs.promote, { id });
  expect((await flow()).ownedModel).toBe(run);
  expect((await post("/v1/evaluations", gate(0.1), TRAINER)).status).toBe(409);
  await admin.mutation(api.runs.retire, { id });
  expect((await flow()).ownedModel).toBeNull();

  const log = await admin.query(api.workspace.auditLog, {});
  expect(log.map((e) => e.action)).toContain("dataset.export");
});

describe("sample workspace", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const samples = (t: Awaited<ReturnType<typeof setup>>["t"]) =>
    t.run(async (ctx) => (await ctx.db.query("workspaces").collect()).filter((w) => w.isSample));

  test("holds the real run, rebuilt to the same fingerprint", async () => {
    const { t } = await setup();
    await t.mutation(internal.seed.run, {});
    vi.stubEnv("SAMPLE_MODE", "true");
    const dataset = (await t.query(api.datasets.list, {})).find((d) => d.workflowName === "Bank questions");
    expect(dataset).toMatchObject({ fingerprint: BANK_FINGERPRINT, examples: 500, corrections: 360, tests: 100 });
    const run = (await t.query(api.runs.list, {})).find((r) => r.name === "bank-questions-v1-sft-1");
    expect(run).toMatchObject({ status: "evaluated", passes: true, result: { untrained: 0.29, tests: 100 } });
  });

  test("starts over at night, and touches no other workspace", async () => {
    const { t, a, post } = await setup();
    await post("/v1/traces", trace("1"));
    await t.mutation(internal.seed.run, {});
    vi.stubEnv("SAMPLE_MODE", "true");
    const [before] = await samples(t);
    const visitorKey = await t.action(api.workspace.createKey, { name: "visitor", kind: "app" });
    expect((await post("/v1/traces", trace("mess"), visitorKey)).status).toBe(201);
    const count = (workspaceId: typeof a) =>
      t.run(async (ctx) => {
        let n = 0;
        for (const table of ["traces", "auditEvents", "apiKeys", "workflows", "sources", "runs", "datasets", "dailyUsage"] as const) {
          n += (await ctx.db.query(table).collect()).filter((r) => r.workspaceId === workspaceId).length;
        }
        return n;
      });
    const mine = await count(a);

    // Off by default.
    await t.mutation(internal.seed.reset, {});
    expect((await samples(t)).map((w) => w._id)).toEqual([before._id]);

    vi.stubEnv("SAMPLE_RESET", "true");
    await t.mutation(internal.seed.reset, {});
    // The new sample is there before the old one is gone.
    expect((await t.query(api.runs.list, {})).length).toBeGreaterThan(0);
    await t.finishAllScheduledFunctions(vi.runAllTimers, 200);

    const after = await samples(t);
    expect(after).toHaveLength(1);
    expect(after[0]._id).not.toBe(before._id);
    expect(await count(before._id)).toBe(0);
    expect(await t.run(async (ctx) => (await ctx.db.query("datasetItems").collect()).length)).toBe(516);
    expect((await post("/v1/traces", trace("late"), visitorKey)).status).toBe(401);
    expect(await count(a)).toBe(mine);

    // The live sample and real workspaces cannot be swept, even if asked.
    await t.mutation(internal.seed.sweep, { workspaceId: a });
    await t.mutation(internal.seed.sweep, { workspaceId: after[0]._id });
    expect(await count(a)).toBe(mine);
    expect(await samples(t)).toHaveLength(1);
  });
});
