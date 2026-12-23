import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

const clientId = env.WORKOS_CLIENT_ID;

// WorkOS signs access tokens and Convex checks them against WorkOS's public
// keys. Convex insists that a variable it reads here is set, so any client id
// that does not look like one, such as "none", means no token is accepted.
//
// The issuer can name a different client id from ours, so it has its own
// variable. Every app in the WorkOS environment shares it and the token has no
// audience, so `signedIn` in lib/access.ts also checks which app it is for.
export default {
  providers: clientId?.startsWith("client_")
    ? [
        {
          type: "customJwt",
          issuer: env.WORKOS_ISSUER!,
          algorithm: "RS256",
          jwks: `https://api.workos.com/sso/jwks/${clientId}`,
        },
      ]
    : [],
} satisfies AuthConfig;
