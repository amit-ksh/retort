import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const SITE = "https://retort.example";

const token = (org?: string) => `x.${btoa(JSON.stringify({ sid: "session_1", org_id: org }))}.x`;
type Sent = Record<string, string>;

/** A small WorkOS that remembers what it was sent. */
function fakeWorkOS(answer: (sent: Sent) => [status: number, body: object]) {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toBe("https://api.workos.com/user_management/authenticate");
    sent.push(JSON.parse(String(init.body)));
    const [status, body] = answer(sent.at(-1)!);
    return Response.json(body, { status });
  });
  return sent;
}
const welcome = (sent: Sent): [number, object] => [
  200,
  { user: { id: "user_1" }, organization_id: sent.organization_id ?? null, access_token: token(sent.organization_id), refresh_token: "refresh_1" },
];

/** A browser: it keeps cookies and sends them back. */
function browser() {
  const t = convexTest(schema, modules);
  const jar = new Map<string, string>();
  const visit = async (path: string, init: RequestInit = {}) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await t.fetch(path, { ...init, headers: { ...init.headers, ...(cookie && { Cookie: cookie }) } });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (line.includes("Max-Age=0")) jar.delete(name);
      else jar.set(name, value);
    }
    return response;
  };
  const post = (path: string, body: object = {}, origin = SITE) =>
    visit(path, { method: "POST", headers: { Origin: origin }, body: JSON.stringify(body) });
  /** Goes to WorkOS and back. */
  const signIn = async () => {
    const away = new URL((await visit("/sign-in")).headers.get("Location")!);
    return await visit(`/callback?code=code_1&state=${away.searchParams.get("state")}`);
  };
  return { jar, visit, post, signIn };
}

beforeEach(() => {
  vi.stubEnv("CONVEX_SITE_URL", SITE);
  vi.stubEnv("WORKOS_CLIENT_ID", "client_test");
  vi.stubEnv("WORKOS_API_KEY", "sk_test");
  vi.stubEnv("KEY_SECRET", "k".repeat(64));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("sign in, open a workspace and sign out", async () => {
  const sent = fakeWorkOS(welcome);
  const { jar, visit, post, signIn } = browser();

  const away = new URL((await visit("/sign-up?invitation_token=inv_1")).headers.get("Location")!);
  expect(away.origin + away.pathname).toBe("https://api.workos.com/user_management/authorize");
  expect(Object.fromEntries(away.searchParams)).toMatchObject({
    client_id: "client_test", redirect_uri: `${SITE}/callback`, provider: "authkit", screen_hint: "sign-up", invitation_token: "inv_1",
  });

  const back = await signIn();
  expect(back.headers.get("Location")).toBe("/app");
  expect(sent[0]).toMatchObject({ grant_type: "authorization_code", code: "code_1", client_secret: "sk_test" });
  // The proof belongs to the challenge that went out: same browser, same attempt.
  expect(sent[0].code_verifier).toMatch(/^[\w-]{43}$/);
  expect([...jar.keys()].sort()).toEqual(["__Host-retort-session", "retort-signed-in"]);

  const session = await post("/session", { organizationId: "org_1" });
  expect(await session.json()).toEqual({ userId: "user_1", organizationId: "org_1", accessToken: token("org_1") });
  expect(session.headers.get("Cache-Control")).toBe("no-store");
  expect(sent[1]).toMatchObject({ grant_type: "refresh_token", refresh_token: "refresh_1", organization_id: "org_1" });

  const { url } = await (await post("/session/end")).json();
  expect(url).toBe(`https://api.workos.com/user_management/sessions/logout?session_id=session_1&return_to=${encodeURIComponent(SITE)}`);
  expect(jar.size).toBe(0);
  expect((await post("/session")).status).toBe(401);
});

test("the refresh token is locked, hidden from scripts, and never sent to the page", async () => {
  fakeWorkOS(welcome);
  const { signIn, post } = browser();
  const cookies = (await signIn()).headers.getSetCookie();
  const session = cookies.find((line) => line.startsWith("__Host-retort-session"))!;
  for (const rule of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"]) expect(session).toContain(rule);
  expect(cookies.join()).not.toContain("refresh_1");
  expect(await (await post("/session")).text()).not.toContain("refresh_1");
});

test("a sign-in only finishes in the browser that started it", async () => {
  const sent = fakeWorkOS(welcome);
  const [me, other] = [browser(), browser()];
  const state = new URL((await other.visit("/sign-in")).headers.get("Location")!).searchParams.get("state");
  await me.visit("/sign-in");
  for (const [who, path] of [
    [me, `/callback?code=code_1&state=${state}`],
    [browser(), `/callback?code=code_1&state=${state}`],
    [browser(), "/callback?code=code_1&state="],
    [browser(), "/callback?error=access_denied"],
  ] as const) {
    expect((await who.visit(path)).headers.get("Location")).toBe("/sign-in/problem");
    expect(who.jar.size).toBe(0);
  }
  expect(sent).toEqual([]);
});

test("other websites cannot use the session, and a changed cookie does not open", async () => {
  const sent = fakeWorkOS(welcome);
  const { jar, post, signIn } = browser();
  await signIn();
  for (const path of ["/session", "/session/end"]) {
    expect((await post(path, {}, "https://evil.example")).status).toBe(403);
  }
  expect(jar.size).toBe(2);
  jar.set("__Host-retort-session", btoa("made up by someone else"));
  expect((await post("/session")).status).toBe(401);
  expect(jar.size).toBe(0);
  expect(sent).toHaveLength(1);
});

test("a finished session signs out, and a passing fault does not", async () => {
  let answer: [number, object] = [503, {}];
  fakeWorkOS((sent) => (sent.grant_type === "authorization_code" ? welcome(sent) : answer));
  const { jar, post, signIn } = browser();
  await signIn();
  for (const [status, want] of [[503, 503], [429, 503]]) {
    answer = [status, {}];
    expect((await post("/session")).status).toBe(want);
  }
  answer = [403, { error: "access_denied" }];
  expect((await post("/session", { organizationId: "org_theirs" })).status).toBe(403);
  expect(jar.size).toBe(2);
  answer = [400, { error: "invalid_grant" }];
  expect((await post("/session")).status).toBe(401);
  expect(jar.size).toBe(0);
});

test("without its settings, the sample opens and nobody is sent to WorkOS", async () => {
  const sent = fakeWorkOS(welcome);
  vi.stubEnv("WORKOS_CLIENT_ID", "none");
  const { visit, post } = browser();
  for (const path of ["/sign-in", "/sign-up"]) expect((await visit(path)).headers.get("Location")).toBe("/app");
  expect((await visit("/callback?code=a&state=b")).headers.get("Location")).toBe("/sign-in/problem");
  expect((await post("/session")).status).toBe(401);
  expect(sent).toEqual([]);
});
