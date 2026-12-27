import type { AuthConfig } from "convex/server";
import { env } from "./_generated/server";

// Convex accepts a sign-in token only if this Clerk app issued it.
export default {
  providers: [
    { domain: env.CLERK_JWT_ISSUER_DOMAIN, applicationID: "convex" },
  ],
} satisfies AuthConfig;
