// Puts Retort online: node scripts/site.mjs <deployment name>
//
// Builds the pages as static files that talk to that Convex deployment, deploys
// the backend, then uploads the pages. Convex serves both from one address.
import { spawnSync } from "node:child_process";
import { readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const name = process.argv[2];
if (!/^[a-z]+-[a-z]+-\d+$/.test(name ?? "")) {
  console.error("Usage: node scripts/site.mjs <deployment name, like happy-otter-123>");
  process.exit(1);
}

function run(command, env) {
  console.log(`\n> ${command}`);
  const { status } = spawnSync(command, { stdio: "inherit", shell: true, env: { ...process.env, ...env } });
  if (status !== 0) process.exit(status ?? 1);
}

// On Windows, Next.js writes the page data __next.app.runs.__PAGE__.txt as folders,
// __next.app/runs/__PAGE__.txt, and then asks for the dotted name.
function flatten(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const path = join(dir, entry.name);
    if (!entry.name.startsWith("__next.")) {
      flatten(path);
      continue;
    }
    for (const file of readdirSync(path, { recursive: true, withFileTypes: true })) {
      if (!file.isFile()) continue;
      const from = join(file.parentPath, file.name);
      renameSync(from, `${path}.${from.slice(path.length + 1).replaceAll(/[\\/]/g, ".")}`);
    }
    rmSync(path, { recursive: true });
  }
}

// Sign-in is on once scripts/sign-in.mjs has given the deployment what it needs.
const names = spawnSync(`npx convex env list --names-only --deployment ${name}`, { shell: true, encoding: "utf8" });
if (names.status !== 0) {
  console.error(`Could not read the settings of ${name}. Are you signed in to Convex?`);
  process.exit(1);
}
const has = (setting) => names.stdout.split(/\s+/).includes(setting);
const signIn = ["WORKOS_CLIENT_ID", "WORKOS_ISSUER", "WORKOS_API_KEY", "KEY_SECRET"].every(has);
console.log(`Sign-in: ${signIn ? "on" : "off, run scripts/sign-in.mjs to turn it on"}`);

const target = { CONVEX_DEPLOYMENT: `prod:${name}` };
run("npx next build", {
  STATIC_SITE: "true",
  NEXT_PUBLIC_CONVEX_URL: `https://${name}.convex.cloud`,
  NEXT_PUBLIC_CONVEX_SITE_URL: `https://${name}.convex.site`,
  NEXT_PUBLIC_WORKOS_REDIRECT_URI: signIn ? `https://${name}.convex.site/callback` : "",
});
flatten("out");
run("npx convex deploy --yes", target);
run("npx @convex-dev/static-hosting upload --dist out --no-spa --prod", target);
console.log(`\nOnline at https://${name}.convex.site`);
