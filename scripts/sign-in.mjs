// Turns on WorkOS sign-in for a site online, without showing the secret key:
//   node scripts/sign-in.mjs happy-otter-123
//
// Takes the client id from .env.local, and the secret key from the Convex on this
// machine. Tells WorkOS the site's addresses, then gives the deployment its
// settings. Safe to run again. Publish with scripts/site.mjs afterwards.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));

const name = process.argv[2];
if (!/^[a-z]+-[a-z]+-\d+$/.test(name ?? "")) stop("Usage: node scripts/sign-in.mjs <deployment name, like happy-otter-123>");
const site = `https://${name}.convex.site`;

function stop(message) {
  console.error(message);
  process.exit(1);
}

const local = { ...process.env, CONVEX_AGENT_MODE: "anonymous" };
const get = (setting) => {
  const { status, stdout } = spawnSync(`npx convex env get ${setting}`, { shell: true, encoding: "utf8", env: local });
  return status === 0 ? stdout.trim() : "";
};

const file = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
const clientId = /^WORKOS_CLIENT_ID\s*=\s*["']?(client_\w+)/m.exec(file)?.[1];
if (!clientId) stop("WORKOS_CLIENT_ID: not found in .env.local");
const key = get("WORKOS_API_KEY");
if (!/^sk_\w+$/.test(key)) stop("WORKOS_API_KEY: not found in the Convex on this machine. Set it there first: npx convex env set WORKOS_API_KEY");

async function workos(path, body) {
  const response = await fetch(`https://api.workos.com${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  }).catch(() => stop("WorkOS could not be reached. Try again."));
  return { status: response.status, body: await response.json().catch(() => null) };
}

// The issuer can name a different client id from ours, so ask.
const { body: about } = await workos(`/user_management/${clientId}/.well-known/openid-configuration`);
if (!/^https:\/\/\S+$/.test(about?.issuer ?? "")) stop("WorkOS did not name the issuer for this client id.");

for (const [what, path, uri] of [
  ["Callback", "/user_management/redirect_uris", `${site}/callback`],
  ["Sign-out", "/user_management/logout_uris", site],
]) {
  const { status, body } = await workos(path, { uri });
  const known = status === 409 || (status === 422 && /already|exist|duplicate|taken/i.test(JSON.stringify(body)));
  if (status >= 300 && !known) stop(`${what} address: WorkOS answered ${status}: ${body?.message ?? "no reason given"}`);
  console.log(`${what} address: ${uri} ${known ? "was already there" : "added"}`);
}

// Values go in through a pipe, so they are never in a command line.
for (const [setting, value] of [
  ["WORKOS_ISSUER", about.issuer],
  ["WORKOS_API_KEY", key],
  ["WORKOS_CLIENT_ID", clientId],
]) {
  const { status } = spawnSync(`npx convex env set ${setting} --force --deployment ${name}`, {
    shell: true,
    input: value,
    stdio: ["pipe", "ignore", "ignore"],
  });
  if (status !== 0) stop(`${setting}: could not be set on ${name}. Are you signed in to Convex?`);
  console.log(`${setting}: set`);
}
console.log(`\nNow publish: node scripts/site.mjs ${name}`);
