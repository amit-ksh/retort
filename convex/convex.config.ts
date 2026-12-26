import { defineApp } from "convex/server";
import { v } from "convex/values";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";
import staticHosting from "@convex-dev/static-hosting/convex.config.js";

// Everything is optional, so the sample workspace runs with no accounts at all.
const app = defineApp({
  env: {
    SAMPLE_MODE: v.optional(v.string()),
    SAMPLE_RESET: v.optional(v.string()),
    // Which paid features the public sample may use: "calls,checks".
    SAMPLE_ALLOWS: v.optional(v.string()),
    ASSEMBLYAI_API_KEY: v.optional(v.string()),
    DAYTONA_API_KEY: v.optional(v.string()),
    // Encrypts the Hedra keys that customers add, and session cookies. Made by
    // scripts/keys.mjs. If it changes, every stored key has to be added again.
    KEY_SECRET: v.optional(v.string()),
    SENTRY_CLIENT_SECRET: v.optional(v.string()),
    SENTRY_WORKSPACE_SLUG: v.optional(v.string()),
    WORKOS_CLIENT_ID: v.optional(v.string()),
    WORKOS_ISSUER: v.optional(v.string()),
    WORKOS_API_KEY: v.optional(v.string()),
  },
});
app.use(rateLimiter);
app.use(staticHosting); // holds the website; http.ts serves it

export default app;
