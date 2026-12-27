import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const category = v.union(
  v.literal("power_tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("other"),
);

export const condition = v.union(
  v.literal("like_new"),
  v.literal("good"),
  v.literal("fair"),
);

export const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);

export default defineSchema({
  users: defineTable({
    // Comes from the verified sign-in token, never from the browser.
    tokenIdentifier: v.string(),
    name: v.string(),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    // Removed tools stay in the database so past loans keep their history.
    listed: v.boolean(),
  })
    .index("by_owner_listed", ["ownerId", "listed"])
    .index("by_listed", ["listed"])
    .index("by_listed_category", ["listed", "category"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    // Calendar days as YYYY-MM-DD, so they sort and compare as text.
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
  })
    .index("by_tool_status_start", ["toolId", "status", "startDate"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status_end", ["status", "endDate"]),

  // One row per message to a person. `key` names the message, so however many
  // times Convex or n8n retries, there is only ever one row to act on.
  notifications: defineTable({
    key: v.string(),
    kind: v.union(v.literal("loan_update"), v.literal("overdue_reminder")),
    loanId: v.id("loans"),
    // For loan updates: the status that caused the message.
    loanStatus: v.optional(loanStatus),
    recipientId: v.id("users"),
    state: v.union(
      v.literal("queued"), // waiting for n8n to pick it up
      v.literal("sending"), // claimed by one n8n run
      v.literal("sent"),
      v.literal("failed"), // gave up; an admin can retry
    ),
    // The n8n run that claimed it. Another run may not send it again.
    runId: v.optional(v.string()),
    error: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loanId"])
    .index("by_state", ["state", "updatedAt"]),

  // Failed n8n runs, reported by the error workflow.
  automationErrors: defineTable({
    runId: v.string(),
    workflow: v.string(),
    message: v.string(),
  }).index("by_run", ["runId"]),
});
