/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as crons from "../crons.js";
import type * as datasets from "../datasets.js";
import type * as http from "../http.js";
import type * as ingest from "../ingest.js";
import type * as jobs from "../jobs.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_bank from "../lib/bank.js";
import type * as lib_contracts from "../lib/contracts.js";
import type * as lib_crypto from "../lib/crypto.js";
import type * as lib_gates from "../lib/gates.js";
import type * as lib_keys from "../lib/keys.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_redact from "../lib/redact.js";
import type * as lib_workos from "../lib/workos.js";
import type * as runs from "../runs.js";
import type * as seed from "../seed.js";
import type * as sources from "../sources.js";
import type * as traces from "../traces.js";
import type * as workspace from "../workspace.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  crons: typeof crons;
  datasets: typeof datasets;
  http: typeof http;
  ingest: typeof ingest;
  jobs: typeof jobs;
  "lib/access": typeof lib_access;
  "lib/bank": typeof lib_bank;
  "lib/contracts": typeof lib_contracts;
  "lib/crypto": typeof lib_crypto;
  "lib/gates": typeof lib_gates;
  "lib/keys": typeof lib_keys;
  "lib/limits": typeof lib_limits;
  "lib/redact": typeof lib_redact;
  "lib/workos": typeof lib_workos;
  runs: typeof runs;
  seed: typeof seed;
  sources: typeof sources;
  traces: typeof traces;
  workspace: typeof workspace;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  staticHosting: import("@convex-dev/static-hosting/_generated/component.js").ComponentApi<"staticHosting">;
};
