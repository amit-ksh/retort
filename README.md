# Retort

**Turn rented AI into a model you own.** Your team already fixes the answers your AI gets wrong. Retort turns those fixes into training data, trains a small open-weight model on your own machine, and refuses to approve it until it passes every test you set.

**[Try the live sample](https://hidden-otter-205.convex.site/app)** | **[Architecture](docs/ARCHITECTURE.md)** | **[What is built and what is not](docs/SCOPE.md)**

[![Play the 82 second launch film](docs/images/film.webp)](https://hidden-otter-205.convex.site/#film)

The film is also in this repository: [`public/video/retort-launch.mp4`](public/video/retort-launch.mp4). Voice by [elevenlabs.io](https://elevenlabs.io).

## One real result

We trained Qwen3-0.6B on 400 bank questions, on a laptop, in 97 minutes. Then it answered 100 questions it had never seen.

| | Right topic, out of 100 |
|---|---|
| Before training | 29 |
| After training | **90** |

This compares the small model with itself, not with a large rented model. The questions are from [Banking77](https://huggingface.co/datasets/PolyAI/banking77) (PolyAI, CC BY 4.0).

## How it works

| | |
|---|---|
| ![Review screen: a phone call with the caller's name, phone number and email removed](docs/images/review.webp) | **1. Fix the answers.** Send Retort the answers your AI gives, or a phone call. Names and numbers are removed first. Your people accept what is right and rewrite what is wrong. |
| ![Datasets screen: reviewed answers waiting to be built into a dataset](docs/images/datasets.webp) | **2. Bottle the lessons.** Reviewed answers become a dataset that never changes. Its SHA-256 fingerprint shows exactly what a model learned from. |
| ![Runs screen: the trained model cleared both of its gates](docs/images/runs.webp) | **3. Train and prove it.** Your own machine does the training. The model is then tested on questions held back from it. If it misses one gate, nobody can promote it. |
| ![Overview screen: 34% of last week's answers came from owned models](docs/images/overview.webp) | **4. Watch the water rise.** The overview shows how much of your AI is really yours. |

The pictures show the public sample workspace. Its bank questions run is real, and the other companies, calls and numbers are invented.

## Architecture

![Map of the system: your app, phone calls and errors flow into ingest, review, datasets, the job queue, the trainer, scoring and gates, and end at your model](docs/images/map.webp)

You can [step through this map](https://hidden-otter-205.convex.site/architecture) one connection at a time. The same system as a diagram:

```mermaid
flowchart TB
  app["Your app"] -->|"answers, after the fact"| ingest
  phone["Phone calls"] --> aai["AssemblyAI<br/>removes names and numbers"] --> ingest
  sentry["Sentry alerts"] --> ingest

  subgraph convex["Convex: data, API, permissions, live site"]
    ingest["Ingest<br/>check, redact, store"] --> review["Review<br/>your people"]
    review --> datasets["Datasets<br/>frozen, fingerprinted"]
    datasets --> queue["Job queue"]
    gates{"Every gate<br/>passed?"} -->|yes| approved["Approved model"]
    gates -->|no| blocked["Cannot be promoted"]
  end

  queue -->|"asks for work"| trainer["Trainer<br/>your own machine"]
  trainer -->|"scores and answers"| gates
  daytona["Daytona<br/>your own Python checks"] --> gates

  approved -.-> gateway["Gateway"]
  app -.-> gateway
  gateway -.->|"first"| owned["Your model<br/>on a rented GPU"]
  gateway -.->|"if that fails"| rented["Large model<br/>your Hedra key"]
```

Solid lines have run for real, except Sentry, which was tested with a locally signed alert. Dotted lines are built and tested against a stand-in, but have not run with a funded Hedra account.

- **Your app never waits for Retort.** It reports answers after giving them.
- **The weights stay with you.** The trainer asks for work, so it can sit behind your firewall.
- **The server decides, not the browser.** Workspace, role and gates are checked inside every Convex function.

| Partner | What it does here |
|---|---|
| [Convex](https://convex.dev) | Database, API, scheduling, file storage, live updates, and it serves the site |
| [WorkOS](https://workos.com) | Sign-up, sign-in, organizations and roles |
| [AssemblyAI](https://assemblyai.com) | Writes phone calls down with personal details removed |
| [Daytona](https://daytona.io) | Runs a customer's own scoring code in a throwaway sandbox |
| [Sentry](https://sentry.io) | Links a production error to the answer that caused it |
| [Hedra](https://hedra.com) | Large models and rented GPUs, on the customer's own key |

[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) has the data model, trust boundaries, failure cases and limits.

## Run it

```bash
npm install
npx convex dev                       # terminal 1; choose "start without an account" to stay local
npx convex env set SAMPLE_MODE true  # once
npx convex env set WORKOS_CLIENT_ID none  # once; "none" means no sign-in
npx convex run seed:run              # once, adds the fictional sample workspace
npm run dev                          # terminal 2, then open http://localhost:4310
```

`npm test` runs the backend tests.

## Turn on sign-in

Without these steps the app still works, with the sample workspace only.

1. In the [WorkOS dashboard](https://dashboard.workos.com), open your application's **Redirects** tab and set:
   - Redirect URI: `http://localhost:4310/callback`
   - Sign-out URI: `http://localhost:4310`
   - Initiate login URI: `http://localhost:4310/sign-in`
2. Add to `.env.local`:

   ```bash
   WORKOS_CLIENT_ID=client_...
   WORKOS_COOKIE_PASSWORD=...           # any random text, at least 32 characters
   NEXT_PUBLIC_WORKOS_REDIRECT_URI=http://localhost:4310/callback
   ```

3. Give Convex the issuer, the client id and the secret key. Leave a value off and it asks, which keeps the key out of your shell history:

   ```bash
   npx convex env set WORKOS_ISSUER https://api.workos.com/user_management/client_...
   npx convex env set WORKOS_CLIENT_ID --force
   npx convex env set WORKOS_API_KEY
   ```

   The issuer often names a different client id from yours. Copy it from the `issuer` field at `https://api.workos.com/user_management/<your client id>/.well-known/openid-configuration`.

4. Restart `npm run dev`, or rebuild.

The first person to sign in names a workspace and becomes its admin. That also adds the `admin` and `reviewer` roles in WorkOS. Invite others from the WorkOS dashboard. The default `member` role can look but not change anything.

## Train a model

You need Python 3.11 or newer. An NVIDIA GPU is much faster, but the processor works for a small model: 400 short examples took 97 minutes on a laptop.

1. On **Connect**, create a trainer key.
2. On the machine that will train, install [PyTorch](https://pytorch.org/get-started/locally/) (a CUDA build if it has an NVIDIA GPU), then:

   ```bash
   pip install -r trainer/requirements.txt
   export RETORT_URL=...   # NEXT_PUBLIC_CONVEX_SITE_URL from .env.local
   export RETORT_KEY=...   # the trainer key
   python trainer/train.py
   ```

   In PowerShell, use `$env:RETORT_URL = "..."` instead of `export`.
3. On **Datasets**, build a dataset and plan a run. On **Runs**, press **Train**. It takes about 50 reviewed traces.

The weights are saved in `trainer/out/` and are not uploaded. The answers to the test questions go to Retort, so you can check them again later. Add `--share` to also upload the small trained part (the adapter), which hosting needs.

To repeat our result, download [Banking77](https://huggingface.co/datasets/PolyAI/banking77), set `RETORT_APP_KEY` to an app key, and run `python trainer/banking77.py <folder with train.parquet>`.

## Connect the optional partners

These features stay off until their key is set in Convex. **Connect** shows which ones are on.

| Key | What it turns on | Tried for real |
|---|---|---|
| `ASSEMBLYAI_API_KEY` | **Traces**, "Add a call": a phone recording becomes a trace with names and numbers removed. The recording and AssemblyAI's transcript are deleted | Yes, one made-up call |
| `DAYTONA_API_KEY` | **Runs**, "Add your own check": your Python scores the answers in a throwaway sandbox and becomes a gate | Yes, on 100 answers |

Put the keys in `.env.local`, then copy them into Convex. The script prints their names only:

```bash
node scripts/keys.mjs                    # the Convex on this machine
node scripts/keys.mjs <deployment name>  # one online
```

These cost money, and visitors act as admin in the sample workspace. So there each feature must also be named in `SAMPLE_ALLOWS`, a list such as `calls,checks`, and together they stop after 20 uses a day.

### Hedra: each customer brings their own key

"Ask a large model", hosting on a rented GPU, and the gateway at `POST /v1/chat/completions` run on the customer's own Hedra account. An admin adds the key under **Connect**. Retort asks Hedra for the account's balance to test it, which is free, then stores the key encrypted. No page or API returns it.

- In a company's workspace, the team shares one key.
- In the public sample, a key works only in the browser that added it, and the nightly reset deletes it.
- Removing a key also stops any GPU it pays for.

The encryption secret is `KEY_SECRET`, which `scripts/keys.mjs` makes the first time it runs. If it is lost, every key has to be added again. These features have not run with a funded Hedra account yet.

On Daytona's first two tiers, a sandbox can still reach some of the internet. Each check says whether that was so.

## Put it online

Convex serves the website and the API from one address, so no other host is needed. With a Convex cloud project and a production deployment:

```bash
npx convex env set --deployment <name> SAMPLE_MODE true
npx convex env set --deployment <name> SAMPLE_RESET true   # start the sample over each night
npx convex env set --deployment <name> WORKOS_CLIENT_ID none
node scripts/site.mjs <name>                      # builds, deploys and uploads
npx convex run --deployment <name> seed:run       # once, adds the sample workspace
```

To let people sign up there, first turn on sign-in on this machine, as above, and run `node scripts/keys.mjs <name>` once, which makes the `KEY_SECRET` that locks the session cookie. Then:

```bash
node scripts/sign-in.mjs <name>   # tells WorkOS the site's addresses, and copies the settings without showing them
node scripts/site.mjs <name>      # publish again
```

These pages are static files, so `convex/session.ts` does the part of sign-in that needs a secret, at the same address. On a Node.js host, WorkOS's own library does it instead, in the files ending in `.server.ts`. To invite people from the WorkOS dashboard, set its **Initiate login URI** to `https://<name>.convex.site/sign-in`.

Calls and checks run on your AssemblyAI and Daytona accounts. Each signed-up workspace gets 40 uses a day, and all of them together 200 (`convex/lib/limits.ts`).

With `SAMPLE_MODE` on, anyone with the link can change the sample workspace. `SAMPLE_RESET` starts it over each night at 09:17 UTC, and `npx convex run --deployment <name> seed:reset` does it at once. No other workspace is touched.

The bank questions in `convex/lib/bank.ts` are from Banking77 (PolyAI, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).

## Read next

- `docs/SCOPE.md`: what is built, what is not, and why
- `docs/ARCHITECTURE.md`, and `/architecture` for the map you can step through
- `/design-system`: logo, artwork, tokens, components and motion
- `scripts/dither.py`: turns a painting in `art/source` into site artwork, and `scripts/logo.py` bakes the logo (both need Pillow and NumPy)
- `hackathon.md`: the Build Break log
