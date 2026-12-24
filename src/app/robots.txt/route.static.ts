// A static export needs this line, and the server build refuses it.
// Next.js finds robots.ts and sitemap.ts only under those exact names, so these are routes.
export const dynamic = "force-static";
export { GET } from "./route.server";
