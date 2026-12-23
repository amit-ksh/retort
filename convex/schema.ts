import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const routeValidator = v.union(v.literal("rented"), v.literal("owned"));
export const reviewStatus = v.union(
  v.literal("pending"),
  v.literal("accepted"),
  v.literal("corrected"),
  v.literal("discarded"),
);
export const signalValidator = v.union(
  v.literal("none"),
  v.literal("error"),
  v.literal("override"),
  v.literal("low_confidence"),
);
export const runStatus = v.union(
  v.literal("draft"),
  v.literal("queued"),
  v.literal("training"),
  v.literal("failed"),
  v.literal("evaluated"),
  v.literal("promoted"),
  v.literal("retired"),
);
// How the trainer decides that an answer matches the approved one.
export const compareValidator = v.union(v.literal("whole"), v.literal("sentence"), v.literal("json"));
export const keyKind = v.union(v.literal("app"), v.literal("trainer"));
export const gateValidator = v.object({
  name: v.string(),
  rented: v.number(),
  owned: v.number(),
  minimum: v.number(),
});

export default defineSchema({
  // A workspace is the tenant boundary. Every other table carries workspaceId.
  workspaces: defineTable({
    slug: v.string(),
    name: v.string(),
    externalOrgId: v.optional(v.string()),
    isSample: v.boolean(),
  })
    .index("by_slug", ["slug"])
    .index("by_externalOrgId", ["externalOrgId"]),

  // Display names, copied from WorkOS. Access never depends on this table.
  people: defineTable({ userId: v.string(), name: v.string() }).index("by_userId", ["userId"]),

  // Every model that has answered, and whether its terms allow training on it.
  sources: defineTable({
    workspaceId: v.id("workspaces"),
    model: v.string(),
    mayTrain: v.boolean(),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
  }).index("by_workspace_and_model", ["workspaceId", "model"]),

  // Review counters live on the workflow so the dashboard never scans traces.
  workflows: defineTable({
    workspaceId: v.id("workspaces"),
    slug: v.string(),
    name: v.string(),
    rentedModel: v.string(),
    ownedModel: v.optional(v.string()),
    pending: v.number(),
    // Reviewed traces that no dataset has picked up yet.
    ready: v.number(),
  }).index("by_workspace_and_slug", ["workspaceId", "slug"]),

  traces: defineTable({
    workspaceId: v.id("workspaces"),
    workflowId: v.id("workflows"),
    externalId: v.string(),
    input: v.string(),
    output: v.string(),
    model: v.string(),
    route: routeValidator,
    latencyMs: v.number(),
    costMicros: v.number(),
    signal: signalValidator,
    signalDetail: v.optional(v.string()),
    redactions: v.number(),
    status: reviewStatus,
    correction: v.optional(v.string()),
    reviewedBy: v.optional(v.string()),
    reviewedAt: v.optional(v.number()),
    datasetId: v.optional(v.id("datasets")),
    capturedAt: v.number(),
  })
    .index("by_workspace_and_status_and_capturedAt", ["workspaceId", "status", "capturedAt"])
    .index("by_workflow_and_status_and_capturedAt", ["workflowId", "status", "capturedAt"])
    .index("by_workflow_and_dataset_and_status_and_model", ["workflowId", "datasetId", "status", "model"])
    .index("by_workspace_and_externalId", ["workspaceId", "externalId"]),

  dailyUsage: defineTable({
    workspaceId: v.id("workspaces"),
    workflowId: v.id("workflows"),
    day: v.string(), // YYYY-MM-DD, UTC
    rented: v.number(),
    owned: v.number(),
    costMicros: v.number(),
  })
    .index("by_workspace_and_day", ["workspaceId", "day"])
    .index("by_workflow_and_day", ["workflowId", "day"]),

  datasets: defineTable({
    workspaceId: v.id("workspaces"),
    workflowId: v.id("workflows"),
    version: v.number(),
    examples: v.number(),
    corrections: v.number(),
    preferences: v.number(), // Pairs DPO can learn from
    tests: v.number(), // Held back from training, to score the model on
    models: v.array(v.string()), // Whose answers are in here, besides people's
    fingerprint: v.string(),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_workspace_and_createdAt", ["workspaceId", "createdAt"])
    .index("by_workflow_and_version", ["workflowId", "version"]),

  // Snapshots, not references: a dataset must not change when a trace does.
  datasetItems: defineTable({
    datasetId: v.id("datasets"),
    traceId: v.id("traces"),
    prompt: v.string(),
    chosen: v.string(),
    rejected: v.optional(v.string()),
    original: v.string(), // What the rented model said. For scoring only.
    test: v.boolean(),
  }).index("by_dataset", ["datasetId"]),

  runs: defineTable({
    workspaceId: v.id("workspaces"),
    workflowId: v.id("workflows"),
    datasetId: v.id("datasets"),
    name: v.string(),
    baseModel: v.string(),
    method: v.union(v.literal("sft"), v.literal("dpo")),
    status: runStatus,
    gates: v.array(gateValidator),
    // Set once someone presses Train.
    job: v.optional(
      v.object({
        compare: compareValidator,
        target: v.number(),
        attempt: v.number(),
        step: v.number(),
        steps: v.number(),
        error: v.optional(v.string()),
      }),
    ),
    // When it was queued, then the last word from the trainer.
    heardAt: v.optional(v.number()),
    result: v.optional(v.object({ untrained: v.number(), tests: v.number(), weights: v.string() })),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_workspace_and_createdAt", ["workspaceId", "createdAt"])
    .index("by_workflow_and_status", ["workflowId", "status"])
    .index("by_workspace_and_name", ["workspaceId", "name"])
    .index("by_workspace_and_status_and_heardAt", ["workspaceId", "status", "heardAt"]),

  apiKeys: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    kind: keyKind,
    prefix: v.string(),
    hash: v.string(),
    createdAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_hash", ["hash"])
    .index("by_workspace", ["workspaceId"]),

  // Append only. Nothing patches these rows, and only the nightly reset of the
  // sample workspace deletes any (convex/seed.ts).
  auditEvents: defineTable({
    workspaceId: v.id("workspaces"),
    actor: v.string(),
    action: v.string(),
    target: v.string(),
    at: v.number(),
  }).index("by_workspace_and_at", ["workspaceId", "at"]),
});
