import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  env,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requireAdmin } from "./lib/access";
import { fail } from "./lib/errors";
import { sign } from "./lib/signing";
import { toDay } from "./lib/validate";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** Waits between delivery attempts. After the last one it counts as failed. */
const RETRY_DELAYS = [10 * SECOND, MINUTE, 5 * MINUTE, 30 * MINUTE, 120 * MINUTE];
/** n8n should finish long before this, so a longer wait means it crashed. */
const STUCK_AFTER = 15 * MINUTE;

function byKey(ctx: QueryCtx, key: string) {
  return ctx.db
    .query("notifications")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
}

/**
 * Called in the same transaction as the loan change, so a saved change always
 * has its notification and a failed change never has one.
 */
export async function notifyLoanUpdate(
  ctx: MutationCtx,
  loan: Pick<Doc<"loans">, "_id" | "ownerId" | "borrowerId">,
  loanStatus: Doc<"loans">["status"],
) {
  // Requests and cancellations concern the owner, the answers the borrower.
  const toOwner = loanStatus === "pending" || loanStatus === "cancelled";
  const id = await ctx.db.insert("notifications", {
    key: `loan:${loan._id}:${loanStatus}`,
    kind: "loan_update",
    loanId: loan._id,
    loanStatus,
    recipientId: toOwner ? loan.ownerId : loan.borrowerId,
    state: "queued",
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
    id,
    attempt: 0,
  });
}

/** Only what the message needs: no emails, ids of people or descriptions. */
export const payload = internalQuery({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    const note = await ctx.db.get("notifications", id);
    if (!note || note.state !== "queued") return null;
    const loan = await ctx.db.get("loans", note.loanId);
    if (!loan) return null;
    const [tool, recipient] = await Promise.all([
      ctx.db.get("tools", loan.toolId),
      ctx.db.get("users", note.recipientId),
    ]);
    return {
      key: note.key,
      status: note.loanStatus ?? loan.status,
      recipientName: recipient?.name ?? "Neighbour",
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

/** Sends one signed webhook to n8n, and tries again later if that fails. */
export const deliver = internalAction({
  args: { id: v.id("notifications"), attempt: v.number() },
  handler: async (ctx, { id, attempt }) => {
    const data = await ctx.runQuery(internal.notifications.payload, { id });
    if (!data) return;
    const url = env.N8N_WEBHOOK_URL;
    const secret = env.CONVEX_TO_N8N_SECRET;
    if (!url || !secret) {
      await ctx.runMutation(internal.notifications.giveUp, {
        id,
        error: "n8n is not configured",
      });
      return;
    }
    let error: string;
    try {
      const timestamp = String(Date.now());
      const body = JSON.stringify(data);
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": await sign(secret, `${timestamp}.${body}`),
        },
        body,
        signal: AbortSignal.timeout(10 * SECOND),
      });
      if (response.ok) return;
      error = `n8n answered ${response.status}`;
    } catch {
      error = "n8n could not be reached";
    }
    const delay = RETRY_DELAYS[attempt];
    if (delay === undefined) {
      await ctx.runMutation(internal.notifications.giveUp, { id, error });
    } else {
      await ctx.scheduler.runAfter(delay, internal.notifications.deliver, {
        id,
        attempt: attempt + 1,
      });
    }
  },
});

export const giveUp = internalMutation({
  args: { id: v.id("notifications"), error: v.string() },
  handler: async (ctx, { id, error }) => {
    const note = await ctx.db.get("notifications", id);
    // n8n may have picked it up even though its answer never reached us.
    if (note?.state !== "queued") return;
    await ctx.db.patch("notifications", id, {
      state: "failed",
      error,
      updatedAt: Date.now(),
    });
  },
});

/** Overdue loans whose reminder for today has not been sent or started. */
export const overdue = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status_end", (q) =>
        q.eq("status", "approved").lt("endDate", today),
      )
      .take(200);
    const due = await Promise.all(
      loans.map(async (loan) => {
        const key = `overdue:${loan._id}:${today}`;
        const note = await byKey(ctx, key);
        if (note && note.state !== "failed") return null;
        const [tool, borrower] = await Promise.all([
          ctx.db.get("tools", loan.toolId),
          ctx.db.get("users", loan.borrowerId),
        ]);
        return {
          key,
          recipientName: borrower?.name ?? "Neighbour",
          toolName: tool?.name ?? "a tool",
          endDate: loan.endDate,
        };
      }),
    );
    return due.filter((item) => item !== null);
  },
});

/**
 * n8n asks this right before sending. Only the first run gets `send: true`;
 * the same run asking again after a lost answer gets it too.
 */
export const claim = internalMutation({
  args: { key: v.string(), runId: v.string() },
  handler: async (ctx, { key, runId }) => {
    const note = await byKey(ctx, key);
    if (note) {
      if (note.state === "queued" || note.state === "failed") {
        await ctx.db.patch("notifications", note._id, {
          state: "sending",
          runId,
          error: undefined,
          updatedAt: Date.now(),
        });
        return { send: true };
      }
      return { send: note.state === "sending" && note.runId === runId };
    }

    // Reminders get their row here. Check again that one is really due.
    const [kind, rawLoanId, day] = key.split(":");
    const loanId = ctx.db.normalizeId("loans", rawLoanId ?? "");
    const today = toDay(Date.now());
    if (kind !== "overdue" || !loanId || day !== today) return { send: false };
    const loan = await ctx.db.get("loans", loanId);
    if (loan?.status !== "approved" || loan.endDate >= today) {
      return { send: false };
    }
    await ctx.db.insert("notifications", {
      key,
      kind: "overdue_reminder",
      loanId,
      recipientId: loan.borrowerId,
      state: "sending",
      runId,
      updatedAt: Date.now(),
    });
    return { send: true };
  },
});

/** Records that the message went out. Repeating it changes nothing. */
export const complete = internalMutation({
  args: { key: v.string(), runId: v.string() },
  handler: async (ctx, { key, runId }) => {
    const note = await byKey(ctx, key);
    if (!note || note.runId !== runId) return { recorded: false };
    if (note.state !== "sent") {
      await ctx.db.patch("notifications", note._id, {
        state: "sent",
        error: undefined,
        updatedAt: Date.now(),
      });
    }
    return { recorded: true };
  },
});

/** Called by the n8n error workflow, and safe to repeat. */
export const reportError = internalMutation({
  args: { runId: v.string(), workflow: v.string(), message: v.string() },
  handler: async (ctx, args) => {
    const known = await ctx.db
      .query("automationErrors")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .unique();
    if (!known) {
      await ctx.db.insert("automationErrors", {
        runId: args.runId,
        workflow: args.workflow.slice(0, 100),
        message: args.message.slice(0, 300),
      });
    }
    // Whatever that run had claimed was never confirmed.
    const claimed = await ctx.db
      .query("notifications")
      .withIndex("by_state", (q) => q.eq("state", "sending"))
      .collect();
    for (const note of claimed) {
      if (note.runId !== args.runId) continue;
      await ctx.db.patch("notifications", note._id, {
        state: "failed",
        error: "The n8n run failed, so this may not have been sent",
        updatedAt: Date.now(),
      });
    }
    return { recorded: true };
  },
});

/** Catches runs that died without reporting an error, such as a crash. */
export const failStuck = internalMutation({
  args: {},
  handler: async (ctx) => {
    const stuck = await ctx.db
      .query("notifications")
      .withIndex("by_state", (q) =>
        q.eq("state", "sending").lt("updatedAt", Date.now() - STUCK_AFTER),
      )
      .take(100);
    for (const note of stuck) {
      await ctx.db.patch("notifications", note._id, {
        state: "failed",
        error: "n8n started this but never confirmed it",
        updatedAt: Date.now(),
      });
    }
  },
});

/** The newest thing the automation did for a loan, for the loan's row. */
export async function lastActivity(ctx: QueryCtx, loanId: Id<"loans">) {
  const note = await ctx.db
    .query("notifications")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .first();
  if (!note) return null;
  return { kind: note.kind, state: note.state, at: note.updatedAt };
}

export const problems = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const [failed, errors] = await Promise.all([
      ctx.db
        .query("notifications")
        .withIndex("by_state", (q) => q.eq("state", "failed"))
        .order("desc")
        .take(20),
      ctx.db.query("automationErrors").order("desc").take(20),
    ]);
    return {
      failed: await Promise.all(
        failed.map(async (note) => {
          const loan = await ctx.db.get("loans", note.loanId);
          const tool = loan && (await ctx.db.get("tools", loan.toolId));
          return {
            _id: note._id,
            kind: note.kind,
            toolName: tool?.name ?? "a tool",
            error: note.error ?? "Unknown error",
            at: note.updatedAt,
          };
        }),
      ),
      errors: errors.map(({ _id, _creationTime, workflow, message }) => ({
        _id,
        workflow,
        message,
        at: _creationTime,
      })),
    };
  },
});

export const retry = mutation({
  args: { id: v.id("notifications") },
  handler: async (ctx, { id }) => {
    await requireAdmin(ctx);
    const note = await ctx.db.get("notifications", id);
    if (note?.state !== "failed") {
      fail("CONFLICT", "This notification no longer needs a retry.");
    }
    if (note.kind === "overdue_reminder") {
      fail("INVALID", "Reminders go out again with the next daily run.");
    }
    await ctx.db.patch("notifications", id, {
      state: "queued",
      runId: undefined,
      error: undefined,
      updatedAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
      id,
      attempt: 0,
    });
  },
});
