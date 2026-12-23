// Copies the partner keys from .env.local into Convex, without showing them:
//   node scripts/keys.mjs                  the Convex on this machine
//   node scripts/keys.mjs happy-otter-123  a deployment online
//
// Name more env files at the end to look there for keys that .env.local lacks.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));

const NAMES = ["ASSEMBLYAI_API_KEY", "DAYTONA_API_KEY", "HEDRA_API_KEY"];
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

let failed = false;
for (const name of NAMES) {
  const key = found.get(name);
  if (!key) {
    console.log(`${name}: not found, skipped`);
    continue;
  }
  // The value goes in through a pipe, so it is never in a command line.
  const { status } = spawnSync(`npx convex env set ${name}${target ? ` --deployment ${target}` : ""}`, {
    shell: true,
    input: key.value,
    stdio: ["pipe", "ignore", "ignore"],
    env: { ...process.env, ...(target ? {} : { CONVEX_AGENT_MODE: "anonymous" }) },
  });
  console.log(`${name}: ${status === 0 ? `set, from ${key.file}` : "could not be set. Is Convex running?"}`);
  failed ||= status !== 0;
}
process.exit(failed ? 1 : 0);
