# Retort: system architecture

The visual version is served at `/architecture`. **Built** means it is in this repository and tested. **Built, not run** means it is written and tested against a stand-in, but has never run with the real service. **Planned** means designed here and not written yet.

## 1. What the system must do

1. Capture production model calls without becoming a reason they fail.
2. Keep each customer's data apart, and keep personal identifiers out of storage.
3. Turn human fixes into training data that never changes afterwards.
4. Let a cheaper model take over only after it is proven, and let anyone undo that in seconds.
5. Run fully inside a customer's own infrastructure if they need it to.

## 2. Parts

![Map of the system, from your app to your own model](images/map.webp)

| Part | Job | Runs on | State |
|---|---|---|---|
| Web app | Review, datasets, runs, audit | Next.js 16 | Built |
| Ingest API | Check key, validate, redact, store | Convex HTTP actions | Built |
| Core | Data, permissions, gates, audit log | Convex | Built |
| Error intake | Attach production errors to traces | Sentry webhook | Built |
| Sign-in | People, organizations, roles, company SSO | WorkOS AuthKit, with `convex/session.ts` for the static site | Built. Used with a live WorkOS staging account |
| Call intake | Turn phone calls into redacted traces | AssemblyAI | Built. Tried with one made-up call |
| Source check | Keep a model's answers out of training until an admin clears it | Convex | Built |
| Job queue | Hand runs to trainers, track attempts, replace a silent trainer | Convex | Built |
| Trainer | Fine-tune the base model on one dataset and score it on held-out questions | Any NVIDIA GPU, or the processor for small models, `trainer/` | Built. Trained Qwen3-0.6B on a laptop processor. Not yet run on a GPU |
| Checks | Score both models with the customer's own Python | Daytona sandbox | Built. Tried on the 100 real answers |
| Gateway | Send each request to the approved model | Convex HTTP action | Built, not run |
| Rented model | Answer until an owned model is approved | Hedra chat API | Built, not run |
| Owned model | Serve the approved weights | vLLM in a Hedra GPU sandbox | Built, not run |

## 3. Flows

### Capture (built)

App calls its model, then posts the call to `/v1/traces`. The key decides the workspace. The body is validated with Zod, identifiers are removed, and the trace, the workflow counter and the daily total are written in one transaction. A repeated id returns 200 and writes nothing, so clients can retry safely.

### Phone calls (built)

1. A reviewer uploads a recording of up to 20 MB.
2. Retort hands it to AssemblyAI and deletes its own copy.
3. AssemblyAI replaces names, addresses, phone numbers, emails and account numbers with labels such as `[PERSON_NAME]`. Dates and injuries stay, because a claim is about them.
4. The text becomes a trace to review, and Retort asks AssemblyAI to delete its transcript.

### Run lifecycle

| Stage | What happens | Leaves when |
|---|---|---|
| Draft | A dataset, base model and method are chosen | A person starts it |
| Queued | An admin picks how answers are compared and the score to reach | A trainer claims it |
| Training | The trainer reads the examples, learns, and answers the held-out questions | Scores are posted, or it fails |
| Evaluated | Gates decide if promotion is possible | An admin promotes it |
| Shadow | The gateway sends the owned model a copy of live requests and discards its answers | Agreement holds |
| Serving | The owned model answers. Errors fall back to the rented model | Someone retires it |
| Retired | Kept, and can be promoted again | |

Shadow is planned. Serving is built but not run. Promoting records the approved model, and moves traffic only for apps that use the gateway once that model is hosted. Teams that train somewhere else can still post scores to `/v1/evaluations`.

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Queued: admin presses Train
  Queued --> Training: a trainer claims it
  Training --> Training: silent for ten minutes, another trainer takes over
  Training --> Failed: error
  Failed --> Queued: started again
  Training --> Evaluated: scores posted
  Evaluated --> Promoted: every gate passed
  Promoted --> Retired: admin retires it
  Retired --> Promoted: promoted again
```

```mermaid
sequenceDiagram
  participant P as Admin
  participant R as Retort (Convex)
  participant T as Trainer (your machine)
  P->>R: Train, with a target score
  T->>R: Any work?
  R-->>T: Dataset, base model, attempt number
  loop While training
    T->>R: Progress
  end
  T->>R: Scores, and its answers to the held-back questions
  R->>R: Gate is the target, or the rented model's score if higher
  P->>R: Promote
  alt One gate missed
    R-->>P: Refused
  else All passed
    R-->>P: Approved, and written to the audit log
  end
```

Trainers ask for work, so they need no open port. Every report carries the run name and an attempt number. A trainer that is silent for ten minutes loses the run to the next one that asks, and a report with an old attempt number gets a 410.

One prompt in five is held back to test on, chosen by the hash of the prompt, so a question never moves from the test side to the training side. The trainer reports scores and Retort sets the bar: the target the admin chose, or the rented model's own score if that is higher.

### A customer's own checks (built)

An admin writes `grade(question, answer, approved)` in Python. Retort sends it to a new Daytona sandbox with the held-back questions and both models' answers, and no keys. The score becomes a gate: the minimum the admin chose, or the rented model's own score if that is higher. A run cannot be promoted while a check is running. The sandbox is deleted afterwards.

### Whose answers may teach

Some providers forbid training on their models' output. Each model starts out blocked. Its accepted answers, and the rejected half of a correction, stay out of datasets until an admin clears it. A correction counts as written by a person. What the rented model said is kept for scoring only. Clearance is checked again before an export or a run.

### Gateway (built, not run)

1. Look up the workflow's hosted model. It counts only while its run is promoted.
2. Call it with a ten-second deadline.
3. On an error or a missed deadline, call the rented model instead.
4. Return the answer, then record the trace in the background.

```mermaid
sequenceDiagram
  participant A as Your app
  participant G as Gateway
  participant O as Your hosted model
  participant L as Large rented model
  A->>G: Question
  G->>O: Ask, ten second limit
  alt It answers
    O-->>G: Answer
  else Error or too slow
    G->>L: Ask, on your Hedra key
    L-->>G: Answer
  end
  G-->>A: Answer
  G->>G: Record the trace in the background
```

The gateway is optional. Without it, capture works the same and the customer's app picks the model.

## 4. Data

| Table | Key rule |
|---|---|
| `workspaces` | The tenant. Linked to a WorkOS organization id |
| `people` | Display names copied from WorkOS. Access never depends on it |
| `workflows` | Holds review counters so pages never count traces |
| `traces` | Redacted text only. Locked once in a dataset |
| `datasets`, `datasetItems` | Copies, not links. SHA-256 fingerprint |
| `runs` | Scores freeze when a run is promoted. Holds the training attempt and progress |
| `sources` | One row per model that has answered. Blocked until an admin decides |
| `dailyUsage` | One row per workflow per day |
| `answers` | What the trained model said to each held-back question |
| `checks` | A customer's check or a comparison with a large model, and its score |
| `calls` | Phone calls being written down. Never the audio or the unredacted text |
| `hosts` | Hosted models: GPU, price, end time and state |
| `partnerKeys` | A customer's own Hedra key, encrypted. Only its last four characters can be read back |
| `apiKeys` | SHA-256 hash only. App keys send, trainer keys read datasets and post scores |
| `auditEvents` | Insert only |

Weights stay on the trainer. The run records their folder and SHA-256. With `--share`, the trainer also uploads the adapter, which hosting needs.

## 5. Trust boundaries

| Risk | Answer | State |
|---|---|---|
| Asking for another tenant's data | Workspace comes from the sign-in or key. Foreign rows read as "Not found" | Built |
| A stolen or borrowed session | The refresh token stays in an encrypted cookie that scripts cannot read. Pages get tokens that last minutes. Requests from other websites are refused, and a sign-in only finishes in the browser that started it | Built |
| Someone else's name in the audit log | Convex reads the name from WorkOS. The browser cannot send one | Built |
| Stolen database | Keys are hashed, identifiers are removed before storage | Built |
| Forged Sentry events | HMAC over the raw body, constant-time compare | Built |
| Skipping quality checks | Gates run inside the promote transaction | Built |
| Hostile check code | Runs in a throwaway Daytona sandbox with no Retort secrets. Retort asks for the network to be off. Daytona's first two tiers refuse that and allow some addresses, so the check tests it and shows the result | Built |
| Visitors spending money | Paid features are off in the public sample unless named in `SAMPLE_ALLOWS`, then limited to 20 uses a day | Built |
| New accounts spending money | Calls and checks stop at 40 uses a day per workspace, and 200 for all signed-up workspaces together | Built |
| A customer's Hedra key leaking | Encrypted with a secret that is not in the database, never returned, and only opened inside the job that uses it. In the public sample it works in one browser only | Built |
| A forgotten GPU | An end time, a stop after 15 quiet minutes, and a stop on retire | Built, not run |
| Names and addresses in phone calls | AssemblyAI removes them before Retort stores the text | Built |
| Leaked app key | It can only send. Reading a dataset takes a trainer key | Built |
| Flooding the API | Limit per workspace, so extra keys do not help | Built |
| Training on answers a provider forbids | Blocked by default, cleared by an admin, logged | Built |
| Names and addresses in typed text | Model-based redaction after the pattern pass | Planned |

## 6. When something breaks

| Failure | Effect | Recovery |
|---|---|---|
| Convex is down | Capture stops, live answers continue | Client retries with the same id |
| Rented model is down | Workflows not yet owned fail, as they would without Retort | Provider recovers |
| Owned model is down | Gateway uses the rented model | Automatic |
| Trainer dies mid-training | After ten silent minutes the next trainer starts a new attempt | Automatic, if a trainer is running |
| Many traces at the same moment | Writes to the same counter collide | The API retries for a few seconds, then answers 503 |
| A bad model is promoted | Admin retires it | One click. The gateway stops using it from the next request |
| AssemblyAI or Daytona is down | That call or check fails and says why | Add it again |

## 7. Growth limits

- A dataset build takes 500 traces in one transaction. Larger builds need batches with a "building" state.
- One daily counter per workflow becomes a hot row under heavy traffic. Split it into shards.
- Traces grow without limit. Add a retention period per workspace. Dataset copies survive it.

## 8. Where it can run

| Setup | Core | Training and serving |
|---|---|---|
| Hosted | Convex Cloud | Your trainer, then Hedra for serving |
| Your GPUs | Convex Cloud | Your machines, running `trainer/` |
| Fully private | Self-hosted Convex | Your machines, or Hedra sovereign deployment, which is arranged with their team |

## 9. Partners

A partner is used only where it does a job nothing else in the system does.

| Partner | Why |
|---|---|
| Convex | Transactions, live queries, HTTP and scheduling in one place. The audit guarantees depend on it |
| WorkOS | Company sign-in, organizations and roles. Its token picks the workspace and the role |
| Sentry | Knows which answers broke something |
| Hedra | The large model, and GPUs to rent for serving. Written, not run on a paid account |
| Daytona | Runs scoring code we did not write |
| AssemblyAI | Insurers and banks have much of their work in phone calls |
| Entire | Records how this codebase was built. A development tool, not part of the running system |

Left out for now:

| Partner | Reason |
|---|---|
| Mastra | Its workflows would be a second place to store run state, next to Convex |
| Composio | Useful later, for review alerts in Slack or Teams |
| Firecrawl, Anchor Browser | Nothing here reads the web |
| Supermemory | Datasets must be exact and versioned, which is a different job from memory |
| Photon, Treg, Instabox, Git Cafe | No matching need yet |

## 10. HTTP API (built)

Bodies are JSON, at most 128 KB. `/v1` routes take `Authorization: Bearer rt_…`.

| Route | Body | Replies |
|---|---|---|
| `POST /v1/traces` | `id, workflow, input, output, model`, optional `route, latencyMs, costUsd, confidence, error` | 201, or 200 for a repeated id |
| `POST /v1/overrides` | `id, correction` | 200, or 409 if the trace is in a dataset |
| `POST /v1/evaluations` | `run, gates[]`, with a trainer key | 200, or 409 if the run is training or already released |
| `POST /v1/chat/completions` | OpenAI format, with the workflow's name as `model` | 200, with `X-Retort-Route` saying which model answered |
| `POST /v1/jobs/claim` | `{}`, with a trainer key, like the six below | 200 with a run, or 204 when there is none |
| `POST /v1/jobs/examples` | `run, attempt, cursor` | 200 with 50 examples, or 410 |
| `POST /v1/jobs/progress` | `run, attempt, step, steps` | 200, or 410 |
| `POST /v1/jobs/answers` | `run, attempt, answers[]` | 200, or 410 |
| `POST /v1/jobs/upload` | `run, attempt` | 200 with an upload address, or 410 |
| `POST /v1/jobs/finish` | `run, attempt, rented, owned, untrained, weights`, optional `adapter` | 200, or 410 |
| `POST /v1/jobs/fail` | `run, attempt, error` | 200, or 410 |
| `POST /webhooks/sentry` | Sentry issue alert, signed | 202 with `matched` |

The static site also has `GET /sign-in`, `/sign-up` and `/callback`, and `POST /session` and `/session/end`. They serve Retort's own pages only.

## 11. Settings

| Name | Where | State |
|---|---|---|
| `NEXT_PUBLIC_CONVEX_URL`, `NEXT_PUBLIC_CONVEX_SITE_URL` | `.env.local`, written by `convex dev` | Used |
| `SAMPLE_MODE` | Convex. `true` lets signed-out visitors use the sample workspace as admin, and nothing else | Used |
| `SAMPLE_RESET` | Convex. `true` starts the sample workspace over each night, which also clears its audit log. No other workspace is touched | Used on the live site |
| `SENTRY_CLIENT_SECRET`, `SENTRY_WORKSPACE_SLUG` | Convex | Used when set |
| `WORKOS_CLIENT_ID` | Convex and `.env.local`. `none` in Convex means no sign-in | Used |
| `WORKOS_ISSUER` | Convex. Who signs the tokens, copied from WorkOS. Can name another client id, so Convex also checks each token's `client_id` | Used when set |
| `WORKOS_API_KEY` | Convex only. `scripts/sign-in.mjs` copies all three to a site online | Used when set |
| `WORKOS_COOKIE_PASSWORD`, `NEXT_PUBLIC_WORKOS_REDIRECT_URI` | `.env.local`, for a Node.js server only | Used when set |
| `ASSEMBLYAI_API_KEY`, `DAYTONA_API_KEY` | Convex, copied by `scripts/keys.mjs` | Used when set |
| `KEY_SECRET` | Convex, made by `scripts/keys.mjs`. Encrypts the Hedra keys that customers add, and the static site's session cookie | Needed for both |
| A customer's Hedra key | Convex table `partnerKeys`, encrypted with AES-GCM. Shared by a team, or tied to one browser in the public sample (`convex/vault.ts`) | Added in the app |
| `SAMPLE_ALLOWS` | Convex. Which paid features the public sample may use: `calls`, `checks`. None by default | Used when set |
| `SITE_URL` | `.env.local` or the host. The public address, for canonical links, share pictures and the sitemap. The Convex site works it out itself | Needed on a server host |

## 12. Build order

1. Retraining when enough new corrections arrive, and one-click rollback
2. A first real run of hosting and the gateway, then shadow traffic
