"use client";

import { useAuth } from "@workos-inc/authkit-nextjs/components";
import { useAction, useConvexAuth, useQuery } from "convex/react";
import { LogOut } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Icon } from "@/components/brand/icon";
import { Button } from "@/components/ui/button";
import { ErrorNote } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/field";
import { SIGN_IN } from "@/lib/auth";
import { cn, errorText } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";
import { Door } from "./door";

/** Holds the workspace back until the server says whose it is. */
export function Gate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const waiting = loading || isLoading;
  const current = useQuery(api.account.current, waiting ? "skip" : {});

  if (waiting || !current) return <Wait />;
  // Showing the sample here would hide a broken setup.
  if (user && (!isAuthenticated || current.state === "refused")) {
    return (
      <Door title="Signed in, but not let in">
        <p>WorkOS knows you, but Convex did not accept its token. Check WORKOS_CLIENT_ID and WORKOS_ISSUER in Convex.</p>
        <div className="mt-6">
          <SignOutButton />
        </div>
      </Door>
    );
  }
  if (current.state === "signed-out") {
    return (
      <Door title="Sign in to your workspace">
        <p>If someone invited you, you will land in their workspace. If not, you can start your own.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <a href="/sign-in">Sign in</a>
          </Button>
          <Button asChild size="lg" variant="outline">
            <a href="/sign-up">Sign up</a>
          </Button>
        </div>
      </Door>
    );
  }
  if (current.state === "new") return <Setup orgId={current.orgId} />;
  return children;
}

function Setup({ orgId }: { orgId: string | null }) {
  const { refreshAuth } = useAuth();
  const open = useAction(api.account.open);
  const create = useAction(api.account.createWorkspace);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // The new token carries the organization, which moves the Gate along.
  const enter = useCallback(
    async (organizationId: string) => {
      const result = await refreshAuth({ organizationId });
      if (result?.error) throw new Error(result.error);
    },
    [refreshAuth],
  );

  const start = useCallback(async () => {
    try {
      const step = await open();
      if (step.next === "switch") await enter(step.orgId);
      if (step.next === "name") setAsking(true);
    } catch (e) {
      setError(errorText(e));
    }
  }, [open, enter]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void start();
  }, [start, orgId]);

  if (asking) {
    const submit = async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const name = String(new FormData(event.currentTarget).get("name"));
      setBusy(true);
      setError(undefined);
      try {
        await enter(await create({ name }));
      } catch (e) {
        setError(errorText(e));
        setBusy(false);
      }
    };
    return (
      <Door title="Name your workspace">
        <p>Traces, datasets and runs in it are only visible to people you invite. You will be its admin.</p>
        <form onSubmit={submit} className="mt-7 grid gap-4 text-ink">
          <Field label="Company or team">
            <Input name="name" required maxLength={80} autoComplete="organization" autoFocus />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <Button type="submit" size="lg" disabled={busy}>
            {busy ? "Creating…" : "Create workspace"}
          </Button>
        </form>
      </Door>
    );
  }
  if (!error) return <Wait />;
  return (
    <Door title="Your workspace did not open">
      <ErrorNote>{error}</ErrorNote>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button
          onClick={() => {
            setError(undefined);
            void start();
          }}
        >
          Try again
        </Button>
        <SignOutButton />
      </div>
    </Door>
  );
}

function SignOutButton() {
  const { signOut } = useAuth();
  return (
    <Button variant="outline" onClick={() => signOut()}>
      Sign out
    </Button>
  );
}

function Wait() {
  return (
    <div className="grid min-h-dvh place-items-center" role="status">
      <Icon motion="loop" size={3} />
      <span className="sr-only">Loading</span>
    </div>
  );
}

function Leave() {
  const { user, signOut } = useAuth();
  return (
    user && (
      <button
        type="button"
        onClick={() => signOut()}
        aria-label="Sign out"
        title="Sign out"
        className="pix grid size-10 place-items-center text-white [--p:2px] hover:bg-white/15"
      >
        <LogOut className="size-[18px]" aria-hidden />
      </button>
    )
  );
}

function Join({ className }: { className?: string }) {
  const { user } = useAuth();
  if (user) return null;
  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Button asChild size="sm" variant="ghost" className="px-2.5 text-white hover:bg-white/15 hover:text-white">
        <a href="/sign-in">Sign in</a>
      </Button>
      <Button asChild size="sm" className="bg-white px-3 text-deep shadow-none hover:bg-[#ffebcf]">
        <a href="/sign-up">Sign up</a>
      </Button>
    </div>
  );
}

// Neither shows anything while sign-in is not set up.
/** Signs out. Only for people who are signed in. */
export const LeaveButton = SIGN_IN ? Leave : () => null;
/** Sign in or sign up. Only for visitors to the sample. */
export const JoinButtons = SIGN_IN ? Join : () => null;
