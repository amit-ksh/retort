import type { NextConfig } from "next";

// The static site is served by Convex (see scripts/site.mjs). It has no server,
// so it leaves out every *.server.ts file: the WorkOS routes and the proxy.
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
  pageExtensions: STATIC ? ["tsx", "ts"] : ["server.tsx", "server.ts", "tsx", "ts"],
  turbopack: {
    resolveAlias: STATIC ? { "@workos-inc/authkit-nextjs/components": "./src/lib/no-sign-in.ts" } : {},
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
