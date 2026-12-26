import { z } from "zod";
import { httpAction } from "./_generated/server";
import { openText, sealText, vaultReady } from "./lib/vault";

// Sign-in for the website that Convex serves. Those pages are plain files, so
// the part that needs a secret runs here, at the same address. A Next.js server
// uses WorkOS's own library instead (the *.server.ts files).
//
// The browser holds the WorkOS refresh token in a cookie that scripts cannot
// read, and asks POST /session for a short-lived access token. WorkOS keeps one
// refresh token for the whole session when the secret is sent with it, so
// several tabs can ask at once.

const SESSION = "__Host-retort-session";
const ATTEMPT = "__Host-retort-sign-in";
// Not a secret. Tells the page there is a session to ask for (src/lib/static-auth.tsx).
const HINT = "retort-signed-in";
const MONTH = 30 * 24 * 60 * 60;

const PLACE = "session cookie";
const kept = z.object({ refreshToken: z.string(), sessionId: z.string() });

const ready = () =>
  !!process.env.WORKOS_CLIENT_ID?.startsWith("client_") && !!process.env.WORKOS_API_KEY && vaultReady();

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

const cookie = (name: string, value: string, seconds: number, readable = false) =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; Secure; SameSite=Lax${readable ? "" : "; HttpOnly"}`;
const forgetSession = () => [cookie(SESSION, "", 0), cookie(HINT, "", 0, true)];

function readCookie(req: Request, name: string) {
  const all = (req.headers.get("Cookie") ?? "").split("; ");
  return all.find((one) => one.startsWith(`${name}=`))?.slice(name.length + 1);
}

function reply(status: number, body: object | null, cookies: string[] = [], location?: string) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (body) headers.set("Content-Type", "application/json");
  if (location) headers.set("Location", location);
  for (const one of cookies) headers.append("Set-Cookie", one);
  return new Response(body && JSON.stringify(body), { status, headers });
}
const go = (location: string, cookies?: string[]) => reply(302, null, cookies, location);

const granted = z.object({
  user: z.object({ id: z.string() }),
  organization_id: z.string().nullish(),
  access_token: z.string(),
  refresh_token: z.string(),
});

/** "ended": the session is over. "refused": WorkOS said no. "busy": worth trying again. */
async function authenticate(grant: Record<string, string>): Promise<z.infer<typeof granted> | "ended" | "refused" | "busy"> {
  let response: Response;
  try {
    response = await fetch("https://api.workos.com/user_management/authenticate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: process.env.WORKOS_CLIENT_ID,
        client_secret: process.env.WORKOS_API_KEY,
        ...grant,
      }),
    });
  } catch {
    return "busy";
  }
  if (response.ok) return granted.parse(await response.json());
  const problem = z.object({ error: z.string() }).safeParse(await response.json().catch(() => null));
  console.error(`WorkOS answered ${response.status} to ${grant.grant_type}: ${problem.data?.error ?? "no reason given"}`);
  if (problem.data?.error === "invalid_grant") return "ended";
  return response.status >= 500 || response.status === 429 || response.status === 408 ? "busy" : "refused";
}

// Straight from WorkOS over HTTPS, so there is no signature to check here.
// Convex checks it on every query and mutation.
function sessionId(accessToken: string) {
  const claims = accessToken.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
  return z.object({ sid: z.string() }).parse(JSON.parse(atob(claims))).sid;
}

async function keepSession(session: z.infer<typeof granted>) {
  const value: z.infer<typeof kept> = {
    refreshToken: session.refresh_token,
    sessionId: sessionId(session.access_token),
  };
  return [cookie(SESSION, await sealText(JSON.stringify(value), PLACE), MONTH), cookie(HINT, "1", MONTH, true)];
}

async function openSession(req: Request) {
  const sealed = readCookie(req, SESSION);
  if (!sealed) return null;
  try {
    return kept.parse(JSON.parse(await openText(sealed, PLACE)));
  } catch {
    return null; // Changed by hand, or KEY_SECRET is a new one.
  }
}

// Another website can make a browser send requests here, but not with our address as its origin.
const fromOurPages = (req: Request) => req.headers.get("Origin") === process.env.CONVEX_SITE_URL;

const start = (screen: "sign-in" | "sign-up") =>
  httpAction(async (_ctx, req) => {
    if (!ready()) return go("/app");
    const [state, verifier] = [random(), random()];
    const challenge = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const query = new URLSearchParams({
      client_id: process.env.WORKOS_CLIENT_ID!,
      redirect_uri: `${process.env.CONVEX_SITE_URL}/callback`,
      response_type: "code",
      provider: "authkit",
      screen_hint: screen,
      state,
      code_challenge: base64url(new Uint8Array(challenge)),
      code_challenge_method: "S256",
    });
    // WorkOS adds this to the link in an invitation email.
    const invitation = new URL(req.url).searchParams.get("invitation_token");
    if (invitation) query.set("invitation_token", invitation);
    return go(`https://api.workos.com/user_management/authorize?${query}`, [cookie(ATTEMPT, `${state}.${verifier}`, 600)]);
  });

export const signIn = start("sign-in");
export const signUp = start("sign-up");

/** WorkOS sends people back here. Only the browser that started can finish. */
export const callback = httpAction(async (_ctx, req) => {
  const done = cookie(ATTEMPT, "", 0);
  const params = new URL(req.url).searchParams;
  const [state, verifier] = (readCookie(req, ATTEMPT) ?? "").split(".");
  const code = params.get("code");
  if (!ready() || !code || !state || !verifier || params.get("state") !== state) return go("/sign-in/problem", [done]);
  const session = await authenticate({ grant_type: "authorization_code", code, code_verifier: verifier });
  if (typeof session === "string") return go("/sign-in/problem", [done]);
  return go("/app", [done, ...(await keepSession(session))]);
});

const wanted = z.object({ organizationId: z.string().max(100).optional() });

/** Hands the page a fresh access token, for another organization if it names one. */
export const refresh = httpAction(async (_ctx, req) => {
  if (!fromOurPages(req)) return reply(403, { error: "Ask from Retort's own pages." });
  const want = wanted.safeParse(await req.json().catch(() => null));
  if (!want.success) return reply(400, { error: "Body does not match the contract." });
  const { organizationId } = want.data;
  const held = await openSession(req);
  if (!held || !ready()) return reply(401, { error: "Signed out." }, forgetSession());

  const session = await authenticate({
    grant_type: "refresh_token",
    refresh_token: held.refreshToken,
    ...(organizationId && { organization_id: organizationId }),
  });
  if (session === "busy") return reply(503, { error: "WorkOS is busy. Try again in a moment." });
  if (session === "refused" && organizationId) return reply(403, { error: "You cannot open that workspace." });
  if (typeof session === "string") return reply(401, { error: "Signed out." }, forgetSession());
  return reply(
    200,
    { userId: session.user.id, organizationId: session.organization_id ?? null, accessToken: session.access_token },
    await keepSession(session),
  );
});

/** Forgets the cookie, and says where to go to end the session at WorkOS too. */
export const signOut = httpAction(async (_ctx, req) => {
  if (!fromOurPages(req)) return reply(403, { error: "Ask from Retort's own pages." });
  const held = await openSession(req);
  const query = held && new URLSearchParams({ session_id: held.sessionId, return_to: process.env.CONVEX_SITE_URL! });
  return reply(200, { url: query ? `https://api.workos.com/user_management/sessions/logout?${query}` : "/" }, forgetSession());
});
