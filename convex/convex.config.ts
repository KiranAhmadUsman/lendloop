import { defineApp } from "convex/server";
import { v } from "convex/values";

// Declared here so a deploy fails early if a required setting is missing.
const app = defineApp({
  env: {
    CLERK_JWT_ISSUER_DOMAIN: v.string(),
    // n8n is optional: without it the app works and notifications show as
    // failed for admins. Each direction has its own secret.
    N8N_WEBHOOK_URL: v.optional(v.string()),
    CONVEX_TO_N8N_SECRET: v.optional(v.string()),
    N8N_TO_CONVEX_SECRET: v.optional(v.string()),
  },
});

export default app;
