# Hackathon log

- **Project:** Retort
- **Event:** Build Break
- **What it does:** Turns production model calls and human corrections into versioned training sets, then blocks a small open-weight model from replacing the rented one until it clears every quality gate.
- **Live app:** https://hidden-otter-205.convex.site
- **Repo:** https://github.com/amit-ksh/retort
- **Frontend:** Convex static hosting
- **Convex deployment:** https://hidden-otter-205.convex.cloud
- **Components:** @convex-dev/rate-limiter, @convex-dev/static-hosting
- **Partner stack:** convex, sentry, workos, assemblyai, daytona, hedra
- **Convex features:** schema, tables, indexes, queries, mutations, actions, internal functions, HTTP actions, crons, scheduled functions, file storage, realtime queries, paginated queries
- **Auth:** WorkOS, verified by Convex; on the live site too, beside a sample workspace that needs no account
- **AI models:** Qwen/Qwen3-0.6B, fine-tuned with LoRA by `trainer/`
- **Started:** 2026-12-23T07:34:27Z
- **Last updated:** 2026-12-26T12:22:47Z

## Partner evidence

- **Convex:** schema, live queries, mutations, an action that mints API keys, and the HTTP ingest API (`convex/schema.ts`, `convex/http.ts`, `convex/ingest.ts`, `convex/traces.ts`, `convex/datasets.ts`, `convex/runs.ts`, `convex/jobs.ts`)
- **Sentry:** signed issue-alert webhook that attaches an error to the trace that caused it; off until `SENTRY_CLIENT_SECRET` is set, and tested only with a locally signed payload (`convex/http.ts`, `convex/ingest.ts`, `convex/lib/contracts.ts`)
- **WorkOS:** AuthKit sign-in, organizations as workspaces, and roles read from the access token; used with a live WorkOS staging account (`convex/session.ts`, `src/lib/static-auth.tsx`, `src/proxy.server.ts`, `convex/auth.config.ts`, `convex/account.ts`, `convex/lib/workos.ts`)
- **AssemblyAI:** turns a phone recording into a trace with names and numbers removed, then deletes the transcript; off until `ASSEMBLYAI_API_KEY` is set, and run for real with a made-up call, locally and on the live site (`convex/calls.ts`, `src/components/app/calls.tsx`)
- **Daytona:** runs a customer's own Python check in a throwaway sandbox and uses the score as a gate; off until `DAYTONA_API_KEY` is set, and run for real on 100 answers, locally and on the live site (`convex/lib/daytona.ts`, `convex/checks.ts`)
- **Hedra:** code for comparing with a large model, hosting an approved model on a rented GPU, and a gateway; each customer adds their own key, which is stored encrypted; refusing a wrong key was tried with the real service, the rest only against a stand-in because the account has no credit (`convex/vault.ts`, `convex/lib/hedra.ts`, `convex/hosting.ts`, `convex/gateway.ts`)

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

### 2026-12-23 - e02138a
Phone calls can now become traces. AssemblyAI writes a recording down with names,
phone numbers and emails replaced by labels, and Retort deletes the recording and
asks AssemblyAI to delete its transcript. Tried with one made-up call: the name, phone number and
email were gone, and AssemblyAI listed the transcript as deleted
(`convex/calls.ts`).

A customer can write their own check in Python. It runs in a Daytona sandbox that
is deleted afterwards, and its score becomes a gate. On the real training run, a
check for "names one of the 12 topics" gave the trained model 100 out of 100 and
the untrained one 75. That is an easier test than the 90 out of 100 for the right
topic. On this Daytona plan the sandbox can still reach some of the internet, and
the result says so (`convex/checks.ts`, `convex/lib/daytona.ts`).

Also written, but never run with a real model: a comparison with a large Hedra
model, hosting on a rented GPU, and a gateway that falls back to the large model
(`convex/hosting.ts`, `convex/gateway.ts`). One call and one check
were also run on the live site. 36 backend tests in total, 17 of them new and using stand-ins
for the partners (`convex/partners.test.ts`).

### 2026-12-23 - 5104b9d
Opened phone calls and customer checks to visitors of the live sample, with 20 uses
a day shared between them and a warning that the sample is public. The Hedra
features now say "Coming soon", and the server refuses them until a setting opens
them, because they have not run with a real model (`convex/lib/partners.ts`,
`src/components/app/partners.tsx`). 37 backend tests in total.

### 2026-12-23 - 3f8aa8a
Added a 70 second launch film to the landing page. Its app scenes are screenshots
of the live site with the cursor and zooms animated on top, and it says which
numbers are real. The narration is an ElevenLabs voice. The file loads only when
someone presses play (`src/components/brand/film.tsx`).

Replaced "Coming soon" with a way to bring your own Hedra key. Retort tests the
key by asking Hedra for the balance, stores it encrypted, and never returns it.
A team shares one key. In the public sample, everyone is an admin, so a key works
only in the browser that added it, and the nightly reset deletes it
(`convex/vault.ts`, `convex/lib/vault.ts`). A made-up key was refused by the real
Hedra, locally and on the live site. The features behind the key are still tested
only against a stand-in. 42 backend tests in total.

### 2026-12-23 - 847c137
Made the repository public, after checking every version of every file for keys and
personal details. The README now shows the film, the screens and the architecture,
and `docs/ARCHITECTURE.md` has diagrams of a training run and the gateway. The
landing page plays the film from this repository, and from Convex if GitHub does
not answer (`src/components/brand/film.tsx`).

### 2026-12-24 - Hedra in the launch film
The film is now 82 seconds. A new scene adds a Hedra key, opens "Ask a large model"
with the models and prices Hedra lists, and shows where hosting starts. It was filmed
on a local copy with a placeholder key, and says so on screen. Nothing was run on
Hedra, and the end card says these features have not run on a paid account yet. The
approval scenes were filmed again on the live site, so "Coming soon" is gone from them.

### 2026-12-24 - Search and share tags
Each public page now has its own title, description, canonical address and share
picture. The site has a `robots.txt`, a sitemap of its three public pages, and
structured data describing the app and the film (`src/lib/seo.ts`). The sample
workspace asks search engines not to list it, because visitors change it and it
starts over every night. Animated paintings now start only when they are nearly in
view. In Lighthouse's phone test of the live landing page, the time it was blocked
while loading fell from 1,780 ms (one run) to 850 and 960 ms (two runs).

### 2026-12-26 - Sign-up on the live site
Anyone can now sign up on the live site with WorkOS and get a private workspace. The
sample still opens without an account. The pages are static files, so Convex does the
part that needs a secret, at the same address: it keeps the session in an encrypted
cookie that scripts cannot read, and hands the page tokens that last minutes
(`convex/session.ts`, `src/lib/static-auth.tsx`, `scripts/sign-in.mjs`).

Ran the whole journey in a browser against a local Convex and a stand-in for WorkOS.
That found a loop that asked for a new token about 800 times a minute, now fixed. On the
live site, both buttons reach the real WorkOS pages, and WorkOS accepts the site's key.

Calls and checks are paid for by us, so signed-up workspaces get 40 uses a day each and
200 together (`convex/lib/limits.ts`). 49 backend tests in total.
