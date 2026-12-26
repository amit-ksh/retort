// Copies the partner keys from .env.local into Convex, without showing them:
//   node scripts/keys.mjs                  the Convex on this machine
//   node scripts/keys.mjs happy-otter-123  a deployment online
//
// Name more env files at the end to look there for keys that .env.local lacks.
//
// Also makes KEY_SECRET if there is none yet. It encrypts the Hedra keys that
// customers add in the app, and session cookies, so it is never replaced.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));

const NAMES = ["ASSEMBLYAI_API_KEY", "DAYTONA_API_KEY"];
const args = process.argv.slice(2);
const isDeployment = (arg) => /^[a-z]+-[a-z]+-\d+$/.test(arg);
const target = args.find(isDeployment);
const more = args.filter((arg) => !isDeployment(arg));

const found = new Map();
for (const file of [".env.local", ...more]) {
  if (!existsSync(file)) {
    console.log(`${file}: no such file`);
    continue;
  }
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const [, name, value] = /^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line) ?? [];
    const plain = value?.replace(/^(["'])(.*)\1$/, "$2");
    if (NAMES.includes(name) && plain && !found.has(name)) found.set(name, { file, value: plain });
  }
}

const at = target ? ` --deployment ${target}` : "";
const env = { ...process.env, ...(target ? {} : { CONVEX_AGENT_MODE: "anonymous" }) };
// The value goes in through a pipe, so it is never in a command line.
const set = (name, value) =>
  spawnSync(`npx convex env set ${name}${at}`, { shell: true, input: value, stdio: ["pipe", "ignore", "ignore"], env }).status === 0;

let failed = false;
const list = spawnSync(`npx convex env list --names-only${at}`, { shell: true, encoding: "utf8", env });
if (list.status !== 0) {
  console.log("KEY_SECRET: could not look. Is Convex running?");
  failed = true;
} else if (/^KEY_SECRET$/m.test(list.stdout)) console.log("KEY_SECRET: already there, kept");
else {
  const made = set("KEY_SECRET", randomBytes(32).toString("hex"));
  console.log(`KEY_SECRET: ${made ? "made" : "could not be set"}`);
  failed ||= !made;
}
for (const name of NAMES) {
  const key = found.get(name);
  if (!key) {
    console.log(`${name}: not found, skipped`);
    continue;
  }
  const done = set(name, key.value);
  console.log(`${name}: ${done ? `set, from ${key.file}` : "could not be set. Is Convex running?"}`);
  failed ||= !done;
}
process.exit(failed ? 1 : 0);
