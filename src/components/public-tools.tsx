"use client";

import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { categoryLabels } from "@/lib/labels";

export function PublicTools() {
  const tools = useQuery(api.tools.listPublic);

  if (tools === undefined) return <p className="text-muted">Loading tools…</p>;
  if (tools.length === 0) {
    return (
      <p className="text-muted">Nobody has listed a tool yet.</p>
    );
  }
  return (
    <ul className="divide-y divide-line border-y border-line">
      {tools.map((tool, index) => (
        // The public list has no ids on purpose, so position is the key.
        <li key={index} className="flex justify-between gap-4 py-3">
          <span className="min-w-0 break-words font-medium">{tool.name}</span>
          <span className="shrink-0 text-muted">
            {categoryLabels[tool.category]}
          </span>
        </li>
      ))}
    </ul>
  );
}
