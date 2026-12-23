import type { ReactNode } from "react";

// Stands in for the WorkOS components in the static site, where sign-in is off.
// The real ones call Next.js server actions, which a static site cannot have.
export const AuthKitProvider = ({ children }: { children: ReactNode }) => children;
export const useAuth = () => ({ user: null, organizationId: undefined, loading: false });
export const useAccessToken = () => ({ getAccessToken: async () => undefined, refresh: async () => undefined });
