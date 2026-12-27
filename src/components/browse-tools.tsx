"use client";

import { useMutation, usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { api } from "../../convex/_generated/api";
import { useMe } from "@/components/account";
import {
  Button,
  ConfirmButton,
  ErrorText,
  Field,
  inputStyle,
  List,
  PageTitle,
} from "@/components/ui";
import { localDay } from "@/lib/dates";
import {
  categoryLabels,
  conditionLabels,
  type Category,
} from "@/lib/labels";
import { useSubmit } from "@/lib/use-submit";

type Tool = FunctionReturnType<typeof api.tools.browse>["page"][number];

export function BrowseTools() {
  const [category, setCategory] = useState<Category | "">("");
  const [today] = useState(() => localDay());
  const { results, status, loadMore } = usePaginatedQuery(
    api.tools.browse,
    { today, category: category || undefined },
    { initialNumItems: 20 },
  );

  return (
    <>
      <PageTitle
        title="Browse tools"
        action={
          <label className="flex items-center gap-2 text-sm font-medium">
            Category
            <select
              className="rounded-lg border border-line bg-background px-3 py-2 text-base font-normal"
              value={category}
              onChange={(e) => setCategory(e.target.value as Category | "")}
            >
              <option value="">All</option>
              {Object.entries(categoryLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        }
      />
      {status === "LoadingFirstPage" ? (
        <p className="text-muted">Loading tools…</p>
      ) : results.length === 0 ? (
        <p className="text-muted">
          {category
            ? "No tools in this category yet."
            : "No tools yet. Add yours under My listings."}
        </p>
      ) : (
        <List>
          {results.map((tool) => (
            <ToolRow key={tool._id} tool={tool} today={today} />
          ))}
        </List>
      )}
      {status === "CanLoadMore" && (
        <Button className="mt-6" onClick={() => loadMore(20)}>
          Show more
        </Button>
      )}
    </>
  );
}

function ToolRow({ tool, today }: { tool: Tool; today: string }) {
  const me = useMe();
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);

  return (
    <li className="py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="break-words text-lg font-semibold">{tool.name}</h2>
          <p className="text-sm text-muted">
            {categoryLabels[tool.category]},{" "}
            {conditionLabels[tool.condition].toLowerCase()} condition
          </p>
          <p className="mt-2 break-words">{tool.description}</p>
          <p className="mt-2 text-sm text-muted">
            {tool.isMine ? "Your listing" : `Owner: ${tool.owner.name}`}
            {tool.owner.trustedLender && (
              <span className="ml-2 font-medium text-accent">
                Trusted Lender
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-col items-start gap-3 sm:items-end">
          <span
            className={`text-sm font-medium ${tool.available ? "text-accent" : "text-muted"}`}
          >
            {tool.available ? "Available" : "On loan"}
          </span>
          {!tool.isMine && !asking && !sent && (
            <Button variant="primary" onClick={() => setAsking(true)}>
              Request to borrow
            </Button>
          )}
        </div>
      </div>
      {asking && (
        <RequestForm
          tool={tool}
          today={today}
          onCancel={() => setAsking(false)}
          onSent={() => {
            setAsking(false);
            setSent(true);
          }}
        />
      )}
      {sent && (
        <p role="status" className="mt-3 text-sm font-medium text-accent">
          Request sent. Follow it under My requests.
        </p>
      )}
      {me.role === "admin" && <AdminActions tool={tool} />}
    </li>
  );
}

function RequestForm({
  tool,
  today,
  onCancel,
  onSent,
}: {
  tool: Tool;
  today: string;
  onCancel: () => void;
  onSent: () => void;
}) {
  const request = useMutation(api.loans.request);
  const { busy, error, submit } = useSubmit();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const ok = await submit(() =>
      request({ toolId: tool._id, startDate, endDate }),
    );
    if (ok) onSent();
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 rounded-lg bg-surface p-4">
      <div className="flex flex-wrap items-end gap-4">
        <Field label="From">
          <input
            type="date"
            required
            className={inputStyle}
            min={today}
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (e.target.value > endDate) setEndDate(e.target.value);
            }}
          />
        </Field>
        <Field label="Until">
          <input
            type="date"
            required
            className={inputStyle}
            min={startDate}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </Field>
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={busy}>
            Send request
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
    </form>
  );
}

function AdminActions({ tool }: { tool: Tool }) {
  const remove = useMutation(api.tools.remove);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { busy, error, submit } = useSubmit();
  const trusted = tool.owner.trustedLender;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm text-muted">Admin</span>
        <Button
          disabled={busy}
          onClick={() =>
            submit(() =>
              setTrusted({ userId: tool.owner._id, trusted: !trusted }),
            )
          }
        >
          {trusted
            ? `Remove Trusted Lender from ${tool.owner.name}`
            : `Mark ${tool.owner.name} as Trusted Lender`}
        </Button>
        {!tool.isMine && (
          <ConfirmButton
            confirmLabel="Yes, remove it"
            disabled={busy}
            onConfirm={() => submit(() => remove({ toolId: tool._id }))}
          >
            Remove listing
          </ConfirmButton>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
