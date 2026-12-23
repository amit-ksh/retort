import { z } from "zod";

const text = z.string().trim().min(1).max(32_000);
const id = z.string().trim().min(1).max(128);
const workflowSlug = z.string().regex(/^[a-z0-9-]{1,64}$/, "Use lowercase letters, digits and hyphens");

export const traceBody = z.object({
  id,
  workflow: workflowSlug,
  input: text,
  output: text,
  model: z.string().trim().min(1).max(128),
  route: z.enum(["rented", "owned"]).default("rented"),
  latencyMs: z.number().nonnegative().max(3_600_000).default(0),
  costUsd: z.number().nonnegative().max(1_000).default(0),
  confidence: z.number().min(0).max(1).optional(),
  error: z.string().trim().min(1).max(2_000).optional(),
});

export const overrideBody = z.object({ id, correction: text });

export const evaluationBody = z.object({
  run: z.string().trim().min(1).max(64),
  gates: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        rented: z.number().min(0).max(1),
        owned: z.number().min(0).max(1),
        minimum: z.number().min(0).max(1),
      }),
    )
    .min(1)
    .max(12),
});

const held = { run: z.string().trim().min(1).max(64), attempt: z.number().int().positive() };
const score = z.number().min(0).max(1);
const step = z.number().int().nonnegative().max(10_000_000);

export const claimBody = z.object({});
export const examplesBody = z.object({ ...held, cursor: z.string().max(4_000).nullable() });
export const answersBody = z.object({
  ...held,
  answers: z.array(z.object({ id, owned: z.string().max(32_000) })).min(1).max(50),
});
export const uploadBody = z.object(held);
export const progressBody = z.object({ ...held, step, steps: step });
export const finishBody = z.object({
  ...held,
  rented: score,
  owned: score,
  untrained: score,
  // Where the trainer saved the weights, and their SHA-256. They stay there.
  weights: z.string().trim().min(1).max(200),
  // Only when the trainer was told to share the adapter for hosting.
  adapter: id.optional(),
});

// The part of OpenAI's chat format that the gateway takes. `model` is a workflow.
export const chatBody = z.object({
  model: workflowSlug,
  messages: z
    .array(z.object({ role: z.enum(["system", "developer", "user", "assistant"]), content: text }))
    .min(1)
    .max(50),
  max_tokens: z.number().int().min(1).max(8_192).default(1_024),
  temperature: z.number().min(0).max(2).optional(),
  stream: z.literal(false, "The gateway does not stream yet.").optional(),
});
export type ChatBody = z.infer<typeof chatBody>;
export const failBody = z.object({ ...held, error: z.string().trim().min(1).max(2_000) });

// The part of a Sentry issue-alert payload that Retort reads.
export const sentryEventBody = z.object({
  data: z.object({
    event: z.object({
      title: z.string().max(2_000),
      tags: z.array(z.tuple([z.string(), z.string().nullable()])),
    }),
  }),
});

export const LOW_CONFIDENCE = 0.6;
export type TraceBody = z.infer<typeof traceBody>;
