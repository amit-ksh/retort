# Retort: scope

**Retort turns production traces and human corrections into training sets, then checks a small open-weight model against the rented one before it takes traffic.**

A retort is the glass vessel used in distillation. It is also a sharp reply. In the interface, clouds are the AI you rent and the lake is the AI you own.

## Who it is for

A team in a regulated business (insurance, banking, health) that:

- pays a frontier API for a narrow, repeated task,
- already has people correcting the answers, and
- has to explain to an auditor why a model gave an answer.

## The loop

| Stage | What happens | Who acts |
|---|---|---|
| Capture | The app posts each model call. Errors and customer overrides attach by id. | Your app, Sentry |
| Redact | Structured identifiers are removed before the write. | Retort |
| Correct | A person accepts, fixes or discards the answer. | Reviewer |
| Teach | Reviewed traces freeze into a versioned SFT or DPO dataset. | Reviewer |
| Train | A trainer on the company's own machine learns from the dataset. | Trainer, admin |
| Prove | The trainer reports scores on questions it never saw. A run below any gate cannot be promoted. | Trainer, admin |

## What is built

- Trace ingest with hashed API keys, Zod contracts, idempotent ids and redaction of emails, phone numbers, cards and SSNs
- Override and evaluation endpoints, and a signed Sentry webhook
- Review queue with keyboard control
- Immutable datasets with SHA-256 fingerprints, exported as SFT or DPO JSONL
- Planned runs, gates enforced on the server, promote and retire
- Append-only audit log (only the public sample is ever cleared, by its nightly reset), three roles, and tenant isolation covered by tests
- Sign-in with WorkOS: a new person names a workspace and becomes its admin. Used with a live WorkOS staging account
- Source check: a model's answers cannot train anything until an admin clears it
- Training from the Runs page, on any machine that runs `trainer/`. The first real run took Qwen3-0.6B from 29 to 90 right out of 100 held-back bank questions, on a laptop processor
- Phone calls as traces: AssemblyAI writes a recording down without names, addresses or numbers, then both copies are deleted. Tried with one made-up call
- Checks a customer writes in Python, run in a throwaway Daytona sandbox and used as a gate. Tried on the 100 real answers
- Rate limits per workspace, and separate keys for apps and trainers
- A live site: Convex serves the pages and the API from one address (`scripts/site.mjs`). Its sample workspace holds the real training run and starts over each night
- Landing page with original dithered artwork, design system, animated logo, light and dark themes

## Built, but not run for real

These are open to anyone who adds their own Hedra key under **Connect**. We have tested them against a stand-in for Hedra only, because our Hedra account has no credit. What has run against the real Hedra is the check that refuses a wrong key.

- Comparing an owned model with a large rented one on the same held-back questions
- Hosting an approved model on a rented GPU, with an end time, a stop after 15 quiet minutes, and a stop when it is retired
- A gateway in the OpenAI format: the hosted model answers, and the rented one takes over if it fails or takes more than 10 seconds

## What is not built

| Gap | Why it matters | Needs |
|---|---|---|
| Inviting teammates from Retort | Today an admin invites people in the WorkOS dashboard. | A small invite form |
| Retraining by itself | Someone has to press Train. | A trigger on new corrections |
| Shadow traffic | A new model goes straight to live requests. | The gateway copying requests to it first |
| Names and addresses in typed text | Pattern matching does not catch them. In phone calls AssemblyAI does. | A model-based redaction pass |

## Partners: the brief against what they offer

Checked against each partner's own docs on 2026-12-23.

| Partner | The brief said | What the docs say | Plan |
|---|---|---|---|
| Convex | Store traces | Fits | Built |
| Sentry | Capture failures | Fits | Webhook built; SDK in the app next |
| WorkOS | Tenant isolation, roles, audit logs | Fits | Sign-in, organizations and roles built. The audit log stays in Convex, in the same transaction as the change |
| Hedra | SFT, RL and self-improvement pipelines | Hedra Training is a research preview with access on request. The chat API and GPU sandboxes are documented for use with an API key. | Chat API and GPU hosting built, not run: no credit |
| Entire | Sovereign or on-prem deployment | Entire is a Git host that records the agent sessions behind commits. It does not deploy models. | Use it for build provenance, or drop it |

Daytona (customer-written checks) and AssemblyAI (phone calls as traces) joined later, and both are built. `ARCHITECTURE.md` section 9 lists every partner considered and why some were left out.

Hedra does describe sovereign deployment, through its sales team.

## Order of work

1. Sign-in on the live site, which is static and shows the sample workspace only
2. A funded Hedra account: compare with a large model, then host one and send requests through the gateway
3. Retraining on new corrections, and rollback
4. Shadow traffic
