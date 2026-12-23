# Hackathon log

- **Project:** Retort
- **Event:** Build Break
- **What it does:** Turns production model calls and human corrections into versioned training sets, then blocks a small open-weight model from replacing the rented one until it clears every quality gate.
- **Live app:** https://hidden-otter-205.convex.site
- **Repo:** private
- **Frontend:** Convex static hosting
- **Convex deployment:** https://hidden-otter-205.convex.cloud
- **Components:** @convex-dev/rate-limiter, @convex-dev/static-hosting
- **Partner stack:** convex, sentry, workos
- **Convex features:** schema, tables, indexes, queries, mutations, actions, internal functions, HTTP actions, crons, scheduled functions, realtime queries, paginated queries
- **Auth:** WorkOS, verified by Convex; off on the live site, which shows the sample workspace
- **AI models:** Qwen/Qwen3-0.6B, fine-tuned with LoRA by `trainer/`
- **Started:** 2026-12-23T07:34:27Z
- **Last updated:** 2026-12-23T14:44:47Z

## Partner evidence

- **Convex:** schema, live queries, mutations, an action that mints API keys, and the HTTP ingest API (`convex/schema.ts`, `convex/http.ts`, `convex/ingest.ts`, `convex/traces.ts`, `convex/datasets.ts`, `convex/runs.ts`, `convex/jobs.ts`)
- **Sentry:** signed issue-alert webhook that attaches an error to the trace that caused it; off until `SENTRY_CLIENT_SECRET` is set, and tested only with a locally signed payload (`convex/http.ts`, `convex/ingest.ts`, `convex/lib/contracts.ts`)
- **WorkOS:** AuthKit sign-in, organizations as workspaces, and roles read from the access token; used with a live WorkOS staging account (`src/proxy.server.ts`, `convex/auth.config.ts`, `convex/account.ts`, `convex/lib/workos.ts`)

## Log

### 2026-12-23 - 3da8875
Started Retort. Built the full loop on a local Convex backend: an HTTP API takes
model calls, removes emails, phone numbers, card numbers and SSNs before
storage, and queues them for review. Reviewed traces freeze into versioned
datasets that export as SFT or DPO JSONL (`convex/ingest.ts`,
`convex/datasets.ts`).

Training runs report scores back over HTTP, and the server refuses to promote a
run below any gate. Workspace isolation, three roles and an append-only audit
log sit under every function, with 11 backend tests (`convex/runs.ts`,
`convex/lib/access.ts`, `convex/retort.test.ts`).

Designed the landing page and six workspace screens in Next.js, then rebuilt
them twice the same day around one picture: ember clouds are rented, a jade
lake is owned. The five source paintings were generated with an image model in
Figma. A script dithers them to 14 colors, and a WebGL shader animates four of
them. The dashboard waterline is the real owned share, and each dataset is a
bottle whose landscape is drawn from its hash (`scripts/dither.py`,
`src/components/brand/scene.tsx`, `src/components/brand/landscape.tsx`).

Replaced the first logo with the name standing in rippling water
(`scripts/logo.py`, `src/components/brand/logo.tsx`).

Wrote a system architecture that marks every part as built or planned, and a
map that steps through four stories. Hedra, Daytona and AssemblyAI are planned
there and not used in code yet (`docs/ARCHITECTURE.md`,
`src/components/docs/system-map.tsx`).

Added sign-in with WorkOS. A new person names a workspace and becomes its admin,
and Convex takes the workspace and role from the signed token. Names in the audit
log come from WorkOS, never from the browser (`convex/account.ts`,
`src/components/app/account.tsx`). Drew an icon to go with the logo: an R
standing on the lake, with its own drawing at 16 pixels (`scripts/logo.py`,
`src/components/brand/icon.tsx`).

Signed in with a real WorkOS account and found a bug the local stand-in had
hidden: WorkOS names a different client id as the token issuer. The issuer is now
its own setting, and Convex also checks which app each token is for
(`convex/auth.config.ts`, `convex/lib/access.ts`).

Moved training into Retort. An admin presses Train, a trainer on the company's
own machine picks the run up, and it is scored on questions held back from training.
Retort sets the bar, not the trainer. Answers from a model cannot teach until an
admin clears that model, because some providers forbid it. Added rate limits and
separate keys for apps and trainers, with 17 backend tests in total
(`convex/jobs.ts`, `convex/sources.ts`, `convex/lib/keys.ts`, `trainer/`).

Signed-out visitors open a sample workspace with invented data. Work before the
first commit is dated from file modification times.

### 2026-12-23 - 01337c4
Trained the first real model through Retort. The data is 500 questions that bank
customers asked, each filed by a person under one of 12 card topics (Banking77,
PolyAI, CC BY 4.0). Qwen3-0.6B answered them untrained, people's topics
became the corrections, and it learned from 400. On the 100 held back it went from
29 right to 90, exactly the 90% bar set before training. It took 97 minutes on a
laptop processor, with no GPU (`trainer/learn.py`, `trainer/banking77.py`,
`convex/jobs.ts`).

What that does not show: with 100 questions the true score is likely between 83%
and 94%, three of them closely reword a training question, and the comparison is
with the same small model before training, not with a large rented one.

### 2026-12-23 - 5d5002e
Put Retort online. Convex serves the website and the API from one address: the
pages are built as static files, and a catch-all HTTP route finds them
(`convex/http.ts`, `convex/convex.config.ts`, `scripts/site.mjs`). The live site
opens the invented sample workspace. Sign-in is off there because it needs a
server, and the real training run is not shown there: it ran on a local backend.

### 2026-12-23 - 55b9d1f
Copied the real training run to the live sample workspace, where a note tells it
apart from the invented runs. The 500 questions rebuild a dataset with the same
fingerprint as the one that was trained on (`convex/lib/bank.ts`,
`convex/seed.ts`). Visitors can change the sample, so a daily cron starts it over:
a new workspace takes its place, and scheduled functions delete the old one in
steps. Two new tests cover this, 19 in all (`convex/crons.ts`).
