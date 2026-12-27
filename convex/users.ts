import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/access";
import { fail } from "./lib/errors";

/** Creates the user's record on first sign-in. New users are never admins. */
export const ensure = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) fail("UNAUTHENTICATED", "Please sign in.");
    const name = (identity.name ?? "").trim().slice(0, 80) || "Neighbour";
    const existing = await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", identity.tokenIdentifier),
      )
      .unique();
    if (existing) {
      if (existing.name !== name) {
        await ctx.db.patch("users", existing._id, { name });
      }
      return existing._id;
    }
    return await ctx.db.insert("users", {
      tokenIdentifier: identity.tokenIdentifier,
      name,
      role: "user",
      trustedLender: false,
    });
  },
});

/** The signed-in user, or null while signed out or not set up yet. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) =>
        q.eq("tokenIdentifier", identity.tokenIdentifier),
      )
      .unique();
    if (!user) return null;
    const { _id, name, role, trustedLender } = user;
    return { _id, name, role, trustedLender };
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get("users", userId))) {
      fail("NOT_FOUND", "User not found.");
    }
    await ctx.db.patch("users", userId, { trustedLender: trusted });
  },
});

/**
 * Internal, so no browser can call it. Run it from the Convex dashboard or
 * CLI to choose the first admin.
 */
export const setRole = internalMutation({
  args: {
    userId: v.id("users"),
    role: v.union(v.literal("admin"), v.literal("user")),
  },
  handler: async (ctx, { userId, role }) => {
    await ctx.db.patch("users", userId, { role });
  },
});
