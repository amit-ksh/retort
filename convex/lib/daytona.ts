import { z } from "zod";
import { callPartner, PartnerError } from "./partners";
import { mean } from "./scoring";

// Runs a customer's own check in a throwaway Daytona sandbox. The sandbox gets
// the questions and answers and nothing else: no key, no address of ours.

const API = "https://app.daytona.io/api";
const MAX_INPUT = 4_000_000;
const MARK = "retort-result:";

export type Row = { question: string; approved: string; rented: string; owned: string };

const base64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8_192) binary += String.fromCharCode(...bytes.subarray(i, i + 8_192));
  return btoa(binary);
};

// Runs around the customer's code. It also tries to reach the internet, so the
// result says whether the sandbox was really closed.
export const harness = (code: string, rows: Row[]) => `
import base64, json, socket, traceback
def offline():
    for host in (("1.1.1.1", 443), ("pypi.org", 443)):
        try:
            socket.create_connection(host, timeout=2).close()
            return False
        except OSError:
            pass
    return True
out = {"offline": offline()}
try:
    space = {"__name__": "check"}
    exec(compile(base64.b64decode("${base64(code)}").decode(), "check.py", "exec"), space)
    def score(row, who):
        value = float(space["grade"](row["question"], row[who], row["approved"]))
        if not 0 <= value <= 1:
            raise ValueError("grade() must return a number from 0 to 1")
        return value
    rows = json.loads(base64.b64decode("${base64(JSON.stringify(rows))}"))
    out["rented"] = [score(r, "rented") for r in rows]
    out["owned"] = [score(r, "owned") for r in rows]
except BaseException as error:
    lines = [l for l in traceback.extract_tb(error.__traceback__) if l.filename == "check.py"]
    where = f"Line {lines[-1].lineno}: " if lines else ""
    out["error"] = f"{where}{type(error).__name__}: {error}"[:500]
print()
print("${MARK}" + json.dumps(out))
`;

const scores = z.array(z.number().min(0).max(1));
const resultBody = z.object({
  offline: z.boolean(),
  error: z.string().optional(),
  rented: scores.optional(),
  owned: scores.optional(),
});

export function readResult(output: string, tests: number) {
  const line = output.split("\n").findLast((l) => l.startsWith(MARK));
  let parsed;
  try {
    parsed = resultBody.safeParse(JSON.parse(line?.slice(MARK.length) ?? ""));
  } catch {
    parsed = undefined;
  }
  if (!parsed?.success) throw new PartnerError("The check stopped before it finished. It has one minute to run.");
  const { offline, error, rented, owned } = parsed.data;
  if (error) throw new PartnerError(error);
  if (rented?.length !== tests || owned?.length !== tests) throw new PartnerError("The check did not score every answer.");
  return { offline, rented: mean(rented), owned: mean(owned) };
}

const sandboxBody = z.object({ id: z.string(), state: z.string().nullish(), toolboxProxyUrl: z.string() });

async function daytona(path: string, method = "GET", body?: object) {
  const response = await callPartner(
    "Daytona",
    `${API}${path}`,
    {
      method,
      headers: { Authorization: `Bearer ${process.env.DAYTONA_API_KEY}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    },
    {
      timeout: 60_000,
      explain: (status, text) => (status < 500 && /network/i.test(text) ? NETWORK_RULE : undefined),
    },
  );
  return await response.json().catch(() => null);
}

const NETWORK_RULE = "Daytona refused the network setting.";

async function open() {
  // Deleted when it stops, and after ten minutes whatever happens.
  const settings = { labels: { app: "retort" }, autoStopInterval: 5, autoDeleteInterval: 0, ttlMinutes: 10 };
  try {
    return sandboxBody.parse(await daytona("/sandbox", "POST", { ...settings, networkBlockAll: true }));
  } catch (error) {
    // Daytona's first two tiers set the network rules themselves and refuse any
    // others. Theirs are narrow but not closed, which the harness then reports.
    if (!(error instanceof PartnerError && error.message === NETWORK_RULE)) throw error;
    return sandboxBody.parse(await daytona("/sandbox", "POST", settings));
  }
}

export async function runCheck(code: string, rows: Row[]) {
  const script = harness(code, rows);
  if (script.length > MAX_INPUT) throw new PartnerError("These answers are too long to check in one go.");
  let sandbox = await open();
  const path = `/sandbox/${encodeURIComponent(sandbox.id)}`;
  try {
    for (let tries = 0; sandbox.state !== "started"; tries++) {
      if (tries === 60 || sandbox.state === "error" || sandbox.state === "build_failed") {
        throw new PartnerError("Daytona could not start a sandbox. Try again in a minute.");
      }
      await new Promise((done) => setTimeout(done, 1_000));
      sandbox = sandboxBody.parse(await daytona(path));
    }
    const response = await callPartner(
      "Daytona",
      `${sandbox.toolboxProxyUrl.replace(/\/$/, "")}/${encodeURIComponent(sandbox.id)}/process/code-run`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.DAYTONA_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ code: script, language: "python", timeout: 60 }),
      },
      {
        timeout: 90_000,
        explain: (status) => (status === 408 ? "The check stopped before it finished. It has one minute to run." : undefined),
      },
    );
    const { result } = z.object({ result: z.string() }).parse(await response.json());
    return readResult(result, rows.length);
  } finally {
    await daytona(path, "DELETE").catch(() => console.error("A Daytona sandbox was not deleted. It removes itself within ten minutes."));
  }
}
