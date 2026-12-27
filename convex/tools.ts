import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { getListedTool, requireUser } from "./lib/access";
import { fail } from "./lib/errors";
import { assertDay, cleanText } from "./lib/validate";
import { setStatus } from "./loans";
import { category, condition } from "./schema";

const toolFields = {
  name: v.string(),
  category,
  condition,
  description: v.string(),
};

function cleanTool<T extends { name: string; description: string }>(args: T) {
  return {
    ...args,
    name: cleanText("Name", args.name, 80),
    description: cleanText("Description", args.description, 500),
  };
}

/** On loan from its start day until the owner marks it returned. */
async function isOnLoan(ctx: QueryCtx, tool: Doc<"tools">, today: string) {
  const loan = await ctx.db
    .query("loans")
    .withIndex("by_tool_status_start", (q) =>
      q.eq("toolId", tool._id).eq("status", "approved").lte("startDate", today),
    )
    .first();
  return loan !== null;
}

/** Public page: name and category only. No ids, owners or descriptions. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_listed", (q) => q.eq("listed", true))
      .order("desc")
      .take(50);
    return tools.map(({ name, category }) => ({ name, category }));
  },
});

export const browse = query({
  args: {
    category: v.optional(category),
    today: v.string(),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    assertDay("Today", args.today);
    const wanted = args.category;
    const tools = ctx.db.query("tools");
    const result = await (
      wanted
        ? tools.withIndex("by_listed_category", (q) =>
            q.eq("listed", true).eq("category", wanted),
          )
        : tools.withIndex("by_listed", (q) => q.eq("listed", true))
    )
      .order("desc")
      .paginate(args.paginationOpts);
    const page = await Promise.all(
      result.page.map(async (tool) => {
        const owner = await ctx.db.get("users", tool.ownerId);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          available: !(await isOnLoan(ctx, tool, args.today)),
          isMine: tool.ownerId === user._id,
          owner: {
            _id: tool.ownerId,
            name: owner?.name ?? "Neighbour",
            trustedLender: owner?.trustedLender ?? false,
          },
        };
      }),
    );
    return { ...result, page };
  },
});

export const myListings = query({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const user = await requireUser(ctx);
    assertDay("Today", today);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner_listed", (q) =>
        q.eq("ownerId", user._id).eq("listed", true),
      )
      .order("desc")
      .take(100);
    return await Promise.all(
      tools.map(async (tool) => ({
        ...tool,
        available: !(await isOnLoan(ctx, tool, today)),
      })),
    );
  },
});

export const create = mutation({
  args: toolFields,
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    return await ctx.db.insert("tools", {
      ...cleanTool(args),
      ownerId: user._id,
      listed: true,
    });
  },
});

/** Owner only. Admins can remove a listing but not rewrite it. */
export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const user = await requireUser(ctx);
    const tool = await getListedTool(ctx, toolId);
    if (tool.ownerId !== user._id) {
      fail("FORBIDDEN", "You can only edit your own listings.");
    }
    await ctx.db.patch("tools", toolId, cleanTool(fields));
  },
});

/** Owner or admin. Open requests are declined; approved loans carry on. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const user = await requireUser(ctx);
    const tool = await getListedTool(ctx, toolId);
    if (tool.ownerId !== user._id && user.role !== "admin") {
      fail("FORBIDDEN", "You can only remove your own listings.");
    }
    await ctx.db.patch("tools", toolId, { listed: false });
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status_start", (q) =>
        q.eq("toolId", toolId).eq("status", "pending"),
      )
      .collect();
    for (const loan of pending) {
      await setStatus(ctx, loan, "declined");
    }
  },
});
