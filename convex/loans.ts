import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import {
  getListedTool,
  getLoanAsOwner,
  requireAdmin,
  requireUser,
} from "./lib/access";
import { fail } from "./lib/errors";
import { assertDay, toDay } from "./lib/validate";
import { lastActivity, notifyLoanUpdate } from "./notifications";

const DAY = 24 * 60 * 60 * 1000;
const MAX_LOAN_DAYS = 30;

/** Adds the names the screens need, and nothing else about the people. */
async function withNames(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, owner, borrower, activity] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", loan.ownerId),
    ctx.db.get("users", loan.borrowerId),
    lastActivity(ctx, loan._id),
  ]);
  return {
    ...loan,
    toolName: tool?.name ?? "Removed tool",
    ownerName: owner?.name ?? "Neighbour",
    borrowerName: borrower?.name ?? "Neighbour",
    activity,
  };
}

/** Every status change goes through here, so none misses its notification. */
export async function setStatus(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  status: Doc<"loans">["status"],
) {
  await ctx.db.patch("loans", loan._id, { status });
  await notifyLoanUpdate(ctx, loan, status);
}

/**
 * Two approved loans of one tool may not share a day. An overdue loan keeps
 * blocking until it is returned, because the tool is not back yet.
 */
async function assertFree(
  ctx: MutationCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
) {
  const today = toDay(Date.now());
  const approved = await ctx.db
    .query("loans")
    .withIndex("by_tool_status_start", (q) =>
      q.eq("toolId", toolId).eq("status", "approved").lte("startDate", endDate),
    )
    .collect();
  if (approved.some((l) => l.endDate >= startDate || l.endDate < today)) {
    fail("CONFLICT", "This tool is already lent out for those dates.");
  }
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireUser(ctx);
    const tool = await getListedTool(ctx, toolId);
    if (tool.ownerId === user._id) {
      fail("INVALID", "You cannot borrow your own tool.");
    }
    const start = assertDay("Start date", startDate);
    const end = assertDay("End date", endDate);
    if (end < start) fail("INVALID", "The end date is before the start date.");
    if ((end - start) / DAY + 1 > MAX_LOAN_DAYS) {
      fail("INVALID", `Loans can last up to ${MAX_LOAN_DAYS} days.`);
    }
    // One day of slack, because "today" can still be yesterday in UTC terms.
    if (startDate < toDay(Date.now() - DAY)) {
      fail("INVALID", "The start date is in the past.");
    }
    await assertFree(ctx, toolId, startDate, endDate);
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status_start", (q) =>
        q.eq("toolId", toolId).eq("status", "pending"),
      )
      .collect();
    if (pending.some((l) => l.borrowerId === user._id)) {
      fail("CONFLICT", "You already have an open request for this tool.");
    }
    const people = { ownerId: tool.ownerId, borrowerId: user._id };
    const loanId = await ctx.db.insert("loans", {
      ...people,
      toolId,
      startDate,
      endDate,
      status: "pending",
    });
    await notifyLoanUpdate(ctx, { _id: loanId, ...people }, "pending");
    return loanId;
  },
});

export const respond = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, { loanId, approve }) => {
    const loan = await getLoanAsOwner(ctx, loanId);
    if (loan.status !== "pending") {
      fail("CONFLICT", "This request has already been answered.");
    }
    if (approve) {
      await assertFree(ctx, loan.toolId, loan.startDate, loan.endDate);
    }
    await setStatus(ctx, loan, approve ? "approved" : "declined");
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await getLoanAsOwner(ctx, loanId);
    if (loan.status !== "approved") {
      fail("CONFLICT", "Only an approved loan can be returned.");
    }
    await setStatus(ctx, loan, "returned");
  },
});

export const cancel = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const user = await requireUser(ctx);
    const loan = await ctx.db.get("loans", loanId);
    if (!loan) fail("NOT_FOUND", "Request not found.");
    if (loan.borrowerId !== user._id) {
      fail("FORBIDDEN", "You can only cancel your own requests.");
    }
    if (loan.status !== "pending") {
      fail("CONFLICT", "Only an open request can be cancelled.");
    }
    await setStatus(ctx, loan, "cancelled");
  },
});

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => withNames(ctx, loan)));
  },
});

export const incoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(100);
    return await Promise.all(loans.map((loan) => withNames(ctx, loan)));
  },
});

export const listAll = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const result = await ctx.db
      .query("loans")
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...result,
      page: await Promise.all(result.page.map((loan) => withNames(ctx, loan))),
    };
  },
});
