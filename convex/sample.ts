import type { WithoutSystemFields } from "convex/server";
import type { Doc } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";

type SampleTool = Omit<
  WithoutSystemFields<Doc<"tools">>,
  "ownerId" | "listed"
>;

const neighbours: {
  name: string;
  trustedLender: boolean;
  tools: SampleTool[];
}[] = [
  {
    name: "Sana (sample)",
    trustedLender: true,
    tools: [
      {
        name: "Cordless drill",
        category: "power_tools",
        condition: "good",
        description: "18V with two batteries, a charger and a case of bits.",
      },
      {
        name: "Hedge trimmer",
        category: "garden",
        condition: "fair",
        description: "Corded, 50 cm blade. Please bring your own extension lead.",
      },
    ],
  },
  {
    name: "Omar (sample)",
    trustedLender: false,
    tools: [
      {
        name: "Four-person tent",
        category: "camping",
        condition: "like_new",
        description: "Used twice. Pegs and groundsheet included.",
      },
      {
        name: "Stand mixer",
        category: "kitchen",
        condition: "good",
        description: "5 litre bowl with whisk, beater and dough hook.",
      },
    ],
  },
];

/**
 * Example data for local development: npx convex run sample:add
 * Internal, so no browser can call it, and safe to run more than once. These
 * people have no Clerk account, so nobody can ever sign in as them.
 */
export const add = internalMutation({
  args: {},
  handler: async (ctx) => {
    let added = 0;
    for (const { name, trustedLender, tools } of neighbours) {
      const tokenIdentifier = `sample|${name}`;
      const existing = await ctx.db
        .query("users")
        .withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenIdentifier))
        .unique();
      if (existing) continue;
      const ownerId = await ctx.db.insert("users", {
        tokenIdentifier,
        name,
        role: "user",
        trustedLender,
      });
      for (const tool of tools) {
        await ctx.db.insert("tools", { ...tool, ownerId, listed: true });
        added += 1;
      }
    }
    return { added };
  },
});
