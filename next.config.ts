import type { NextConfig } from "next";

// The static site is served by Convex (see scripts/site.mjs). It has no server,
// so it leaves out every *.server.ts file: the WorkOS routes and the proxy, which
// convex/session.ts replaces. Files ending in .static.ts are its own.
const STATIC = process.env.STATIC_SITE === "true";

const nextConfig: NextConfig = {
  ...(STATIC
    ? { output: "export" }
    : {
        cacheComponents: true,
        partialPrefetching: true,
        redirects: async () => [
          { source: "/architecture.html", destination: "/architecture", permanent: false },
          { source: "/design-system.html", destination: "/design-system", permanent: false },
        ],
      }),
  pageExtensions: STATIC ? ["static.ts", "tsx", "ts"] : ["server.tsx", "server.ts", "tsx", "ts"],
  turbopack: {
    resolveAlias: STATIC ? { "@workos-inc/authkit-nextjs/components": "./src/lib/static-auth.tsx" } : {},
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
