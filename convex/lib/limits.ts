import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

// Counted per workspace, so making more keys does not raise the limit.
export const limits = new RateLimiter(components.rateLimiter, {
  app: { kind: "token bucket", rate: 600, period: MINUTE, capacity: 1_200 },
  trainer: { kind: "token bucket", rate: 240, period: MINUTE },
  newKey: { kind: "token bucket", rate: 20, period: HOUR },
});
