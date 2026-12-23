// Sign-in is on once the redirect address is set. Without it the app still runs
// with the sample workspace. Next.js inlines this value at build time.
export const SIGN_IN = !!process.env.NEXT_PUBLIC_WORKOS_REDIRECT_URI;
