import { ConvexError } from "convex/values";
import { z } from "zod";

// The few WorkOS calls Retort makes. The secret key never leaves Convex.

const named = z.object({ id: z.string(), name: z.string() });
const page = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item) });

async function call<T extends z.ZodType>(schema: T, path: string, body?: object): Promise<z.infer<T>> {
  const key = process.env.WORKOS_API_KEY;
  if (!key) throw new ConvexError("Sign-in is not set up yet: WORKOS_API_KEY is missing in Convex.");
  const response = await fetch(`https://api.workos.com${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!response.ok) {
    console.error(`WorkOS answered ${response.status} to ${path.split("?")[0].split("/").slice(0, 3).join("/")}`);
    throw new ConvexError("WorkOS could not finish that. Try again in a minute.");
  }
  return schema.parse(await response.json());
}

export async function personName(userId: string) {
  const user = await call(
    z.object({ email: z.string(), first_name: z.string().nullish(), last_name: z.string().nullish() }),
    `/user_management/users/${encodeURIComponent(userId)}`,
  );
  return [user.first_name, user.last_name].filter(Boolean).join(" ") || user.email;
}

export const organizationName = async (id: string) =>
  (await call(named, `/organizations/${encodeURIComponent(id)}`)).name;

export async function firstOrganization(userId: string) {
  const query = new URLSearchParams({ user_id: userId, statuses: "active", limit: "1" });
  const found = await call(
    page(z.object({ organization_id: z.string() })),
    `/user_management/organization_memberships?${query}`,
  );
  return found.data[0]?.organization_id ?? null;
}

// WorkOS starts with one role, "member", which Retort treats as viewer. The
// other two are added the first time someone creates a workspace.
export async function ensureRoles() {
  const { data } = await call(page(z.object({ slug: z.string() })), "/authorization/roles");
  const have = new Set(data.map((role) => role.slug));
  for (const [slug, name] of [["admin", "Admin"], ["reviewer", "Reviewer"]]) {
    if (!have.has(slug)) await call(z.unknown(), "/authorization/roles", { slug, name });
  }
}

export async function createOrganization(name: string, adminId: string) {
  const { id } = await call(named, "/organizations", { name });
  await call(z.unknown(), "/user_management/organization_memberships", {
    organization_id: id,
    user_id: adminId,
    role_slug: "admin",
  });
  return id;
}
