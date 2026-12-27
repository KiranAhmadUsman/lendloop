import type { Doc } from "../../convex/_generated/dataModel";

export type Category = Doc<"tools">["category"];
export type Condition = Doc<"tools">["condition"];

export const categoryLabels: Record<Category, string> = {
  power_tools: "Power tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  other: "Other",
};

export const conditionLabels: Record<Condition, string> = {
  like_new: "Like new",
  good: "Good",
  fair: "Fair",
};

export const statusLabels: Record<Doc<"loans">["status"], string> = {
  pending: "Waiting for an answer",
  approved: "Approved",
  declined: "Declined",
  cancelled: "Cancelled",
  returned: "Returned",
};
