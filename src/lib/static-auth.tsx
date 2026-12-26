"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

// Stands in for WorkOS's React components in the static site. The real ones call
// Next.js server actions, which a static site cannot have. This asks Convex, at
// the same address, for the session (convex/session.ts).

type Session = { userId: string; organizationId: string | null; accessToken: string };

const WAITS = [500, 1_000, 2_000, 4_000];
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The session, or null when signed out. Tries again while WorkOS or the network is down. */
async function ask(organizationId?: string): Promise<Session | null> {
  // Set beside the session cookie, which scripts cannot see. It saves visitors who are signed out a request.
  if (!document.cookie.split("; ").includes("retort-signed-in=1")) return null;
  for (let attempt = 0; ; attempt++) {
    const response = await fetch("/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ organizationId }),
    }).catch(() => null);
    if (response?.ok) return await response.json();
    if (response?.status === 401) return null;
    if (response && response.status < 500) throw new Error("This workspace could not be opened.");
    if (attempt === WAITS.length) throw new Error("Sign-in could not be checked. Try again in a minute.");
    await pause(WAITS[attempt]);
  }
}

async function signOut() {
  const response = await fetch("/session/end", { method: "POST" });
  location.assign(response.ok ? (await response.json()).url : "/");
}

function useSession() {
  const [session, setSession] = useState<Session | null>();
  const [failure, setFailure] = useState<Error>();
  const latest = useRef<Session | null>(null);

  // Convex asks for a new token whenever these functions change, so they must
  // not change with the session: that would refresh it again, without end.
  const load = useCallback(async (organizationId?: string) => {
    const next = await ask(organizationId);
    latest.current = next;
    setSession(next);
    return next?.accessToken;
  }, []);
  const refresh = useCallback(() => load(), [load]);
  const getAccessToken = useCallback(async () => latest.current?.accessToken, []);
  const refreshAuth = useCallback(
    async ({ organizationId }: { organizationId?: string } = {}) => {
      try {
        if (!(await load(organizationId))) return { error: "You are signed out." };
      } catch (error) {
        return { error: String(error) };
      }
    },
    [load],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load().catch(setFailure);
  }, [load]);

  return useMemo(
    () => ({
      failure,
      loading: session === undefined,
      user: session ? { id: session.userId } : null,
      organizationId: session?.organizationId ?? undefined,
      refresh,
      getAccessToken,
      refreshAuth,
      signOut,
    }),
    [failure, session, refresh, getAccessToken, refreshAuth],
  );
}

const Auth = createContext<ReturnType<typeof useSession> | null>(null);

export function AuthKitProvider({ children }: { children: ReactNode }) {
  const auth = useSession();
  // Showing the sample instead would look like the workspace had gone.
  if (auth.failure) throw auth.failure;
  return <Auth value={auth}>{children}</Auth>;
}

export function useAuth() {
  const auth = use(Auth);
  if (!auth) throw new Error("useAuth needs an AuthKitProvider.");
  return auth;
}

export const useAccessToken = useAuth;
