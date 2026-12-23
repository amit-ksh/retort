# Retort

**Try it:** https://hidden-otter-205.convex.site (a sample workspace: one real training run, the rest invented)

Turn rented AI into a model you own. Retort turns production traces and human corrections into training sets, then checks a small open-weight model against the rented one before it takes traffic.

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
   - Sign-out redirect: `http://localhost:4310`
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

To try it on real questions, download [Banking77](https://huggingface.co/datasets/PolyAI/banking77) (PolyAI, CC BY 4.0), set `RETORT_APP_KEY` to an app key, and run `python trainer/banking77.py <folder with train.parquet>`. Our run took Qwen3-0.6B from 29 to 90 right out of 100 held-back questions. That compares the small model with itself before training, not with a large rented model.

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

This version is static files, so sign-in is off: WorkOS sign-in uses the files ending in `.server.ts`, which need a Node.js host. With `SAMPLE_MODE` on, anyone with the link can change the sample workspace. `SAMPLE_RESET` starts it over each night at 09:17 UTC, and `npx convex run --deployment <name> seed:reset` does it at once. No other workspace is touched.

The bank questions in `convex/lib/bank.ts` are from Banking77 (PolyAI, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).

## Read next

- `docs/SCOPE.md`: what is built, what is not, and why
- `docs/ARCHITECTURE.md`, and `/architecture` for the map you can step through
- `/design-system`: logo, artwork, tokens, components and motion
- `scripts/dither.py`: turns a painting in `art/source` into site artwork, and `scripts/logo.py` bakes the logo (both need Pillow and NumPy)
- `hackathon.md`: the Build Break log
