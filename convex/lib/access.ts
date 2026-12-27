import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./errors";

/**
 * Every protected function starts with one of these checks. They run on the
 * server, so hiding a button in the UI is never what keeps data safe.
 */
export async function requireUser(
  ctx: QueryCtx | MutationCtx,
): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) fail("UNAUTHENTICATED", "Please sign in.");
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) =>
      q.eq("tokenIdentifier", identity.tokenIdentifier),
    )
    .unique();
  if (!user) fail("UNAUTHENTICATED", "Your account is not set up yet.");
  return user;
}

export async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await requireUser(ctx);
  if (user.role !== "admin") fail("FORBIDDEN", "Admins only.");
  return user;
}

export async function getListedTool(
  ctx: QueryCtx | MutationCtx,
  toolId: Id<"tools">,
) {
  const tool = await ctx.db.get("tools", toolId);
  if (!tool || !tool.listed) fail("NOT_FOUND", "This tool is not available.");
  return tool;
}

/** Loads a loan only if the signed-in user is the tool's owner. */
export async function getLoanAsOwner(ctx: MutationCtx, loanId: Id<"loans">) {
  const user = await requireUser(ctx);
  const loan = await ctx.db.get("loans", loanId);
  if (!loan) fail("NOT_FOUND", "Request not found.");
  if (loan.ownerId !== user._id) {
    fail("FORBIDDEN", "Only the tool's owner can do this.");
  }
  return loan;
}
