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

export const callStatus = v.union(v.literal("working"), v.literal("ready"), v.literal("failed"));
export const checkStatus = v.union(v.literal("running"), v.literal("done"), v.literal("failed"));
export const hostStatus = v.union(
  v.literal("starting"),
  v.literal("ready"),
  v.literal("stopped"),
  v.literal("failed"),
);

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
    // A zip of the trained adapter. Only there when the trainer ran with --share.
    adapter: v.optional(v.id("_storage")),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_workspace_and_createdAt", ["workspaceId", "createdAt"])
    .index("by_workflow_and_status", ["workflowId", "status"])
    .index("by_workspace_and_name", ["workspaceId", "name"])
    .index("by_workspace_and_status_and_heardAt", ["workspaceId", "status", "heardAt"]),

  // What the trained model said to each held-back question, for later checks.
  answers: defineTable({
    runId: v.id("runs"),
    attempt: v.number(),
    itemId: v.id("datasetItems"),
    owned: v.string(),
  }).index("by_run_and_attempt_and_item", ["runId", "attempt", "itemId"]),

  // Work done on a run after training: a customer's own check, run in a Daytona
  // sandbox, or the same questions put to a rented model on Hedra.
  checks: defineTable({
    workspaceId: v.id("workspaces"),
    workflowId: v.id("workflows"),
    runId: v.id("runs"),
    name: v.string(), // The check's name, or the model's
    kind: v.union(v.literal("grader"), v.literal("rented")),
    code: v.optional(v.string()),
    minimum: v.optional(v.number()),
    status: checkStatus,
    score: v.optional(v.number()),
    tests: v.optional(v.number()),
    offline: v.optional(v.boolean()), // Did the sandbox really have no network?
    partnerKey: v.optional(v.id("partnerKeys")), // Who pays for the rented model
    error: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_run", ["runId"])
    .index("by_workflow_and_kind", ["workflowId", "kind"])
    .index("by_workspace", ["workspaceId"]),

  // Phone calls on their way to becoming traces. The audio is deleted as soon as
  // AssemblyAI has it.
  calls: defineTable({
    workspaceId: v.id("workspaces"),
    workflowId: v.id("workflows"),
    name: v.string(),
    status: callStatus,
    traceId: v.optional(v.id("traces")),
    partnerKey: v.optional(v.id("partnerKeys")), // Pays for a first answer, if there is one
    error: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
  }).index("by_workspace", ["workspaceId"]),

  // Approved models running on rented GPUs.
  hosts: defineTable({
    workspaceId: v.id("workspaces"),
    workflowId: v.id("workflows"),
    runId: v.id("runs"),
    partnerKey: v.id("partnerKeys"), // Who pays for it
    status: hostStatus,
    gpu: v.string(),
    usdPerHour: v.number(),
    hours: v.number(),
    sandbox: v.optional(v.string()),
    url: v.optional(v.string()),
    chargedUsd: v.optional(v.number()),
    error: v.optional(v.string()),
    createdBy: v.string(),
    createdAt: v.number(),
  })
    .index("by_workflow_and_status", ["workflowId", "status"])
    .index("by_partnerKey_and_status", ["partnerKey", "status"])
    .index("by_workspace", ["workspaceId"]),

  // Hedra keys that customers brought. Encrypted (lib/vault.ts).
  partnerKeys: defineTable({
    workspaceId: v.id("workspaces"),
    owner: v.string(), // "team", or the hash of a sample visitor's browser secret
    sealed: v.string(),
    ending: v.string(), // The last four characters, to tell keys apart
    addedBy: v.string(),
    createdAt: v.number(),
    removedAt: v.optional(v.number()), // Kept a few minutes to stop a rented GPU
  }).index("by_workspace_and_owner_and_removedAt", ["workspaceId", "owner", "removedAt"]),

  apiKeys: defineTable({
    workspaceId: v.id("workspaces"),
    name: v.string(),
    kind: keyKind,
    prefix: v.string(),
    hash: v.string(),
    owner: v.optional(v.string()), // Whose Hedra key it may spend, in the sample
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
