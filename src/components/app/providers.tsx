"use client";

import { AuthKitProvider, useAccessToken, useAuth } from "@workos-inc/authkit-nextjs/components";
import { ConvexProvider, ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { MotionConfig } from "motion/react";
import { useCallback, useMemo, type ReactNode } from "react";
import { SIGN_IN } from "@/lib/auth";
import { Gate } from "./account";

const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

// Hands the WorkOS access token to Convex.
function useWorkOS() {
  const { user, organizationId, loading } = useAuth();
  const { getAccessToken, refresh } = useAccessToken();
  const userId = user?.id;
  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      if (!userId) return null;
      try {
        const token = forceRefreshToken ? await refresh() : await getAccessToken();
        return token ?? null;
      } catch {
        return null;
      }
    },
    // A new organization means a new token, so it must ask again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, organizationId, getAccessToken, refresh],
  );
  return useMemo(
    () => ({ isLoading: loading, isAuthenticated: !!userId, fetchAccessToken }),
    [loading, userId, fetchAccessToken],
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const content = <MotionConfig reducedMotion="user">{children}</MotionConfig>;
  if (!SIGN_IN) return <ConvexProvider client={convex}>{content}</ConvexProvider>;
  return (
    <AuthKitProvider>
      <ConvexProviderWithAuth client={convex} useAuth={useWorkOS}>
        <Gate>{content}</Gate>
      </ConvexProviderWithAuth>
    </AuthKitProvider>
  );
}
