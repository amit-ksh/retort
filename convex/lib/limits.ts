import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

// Counted per workspace, so making more keys does not raise the limit.
export const limits = new RateLimiter(components.rateLimiter, {
  app: { kind: "token bucket", rate: 600, period: MINUTE, capacity: 1_200 },
  trainer: { kind: "token bucket", rate: 240, period: MINUTE },
  // Paid for with a customer's own key.
  ownKey: { kind: "fixed window", rate: 200, period: DAY },
  // Paid for with ours. Anyone can sign up, so there is also one total for
  // every workspace together: more accounts do not mean more spending.
  paid: { kind: "fixed window", rate: 40, period: DAY },
  paidTotal: { kind: "fixed window", rate: 200, period: DAY },
  samplePaid: { kind: "fixed window", rate: 20, period: DAY },
  newKey: { kind: "token bucket", rate: 20, period: HOUR },
});
