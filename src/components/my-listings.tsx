"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type FormEvent } from "react";
import { api } from "../../convex/_generated/api";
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
  type Condition,
} from "@/lib/labels";
import { useSubmit } from "@/lib/use-submit";

type Listing = FunctionReturnType<typeof api.tools.myListings>[number];

export function MyListings() {
  const [today] = useState(() => localDay());
  const [adding, setAdding] = useState(false);
  const tools = useQuery(api.tools.myListings, { today });

  return (
    <>
      <PageTitle
        title="My listings"
        action={
          !adding && (
            <Button variant="primary" onClick={() => setAdding(true)}>
              List a tool
            </Button>
          )
        }
      />
      {adding && <ToolForm onDone={() => setAdding(false)} />}
      {tools === undefined ? (
        <p className="text-muted">Loading your tools…</p>
      ) : tools.length === 0 ? (
        !adding && (
          <p className="text-muted">You haven&apos;t listed any tools yet.</p>
        )
      ) : (
        <List>
          {tools.map((tool) => (
            <ListingRow key={tool._id} tool={tool} />
          ))}
        </List>
      )}
    </>
  );
}

function ListingRow({ tool }: { tool: Listing }) {
  const remove = useMutation(api.tools.remove);
  const { busy, error, submit } = useSubmit();
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <li className="py-5">
        <ToolForm tool={tool} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-5">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="break-words text-lg font-semibold">{tool.name}</h2>
        <p className="text-sm text-muted">
          {categoryLabels[tool.category]},{" "}
          {conditionLabels[tool.condition].toLowerCase()} condition,{" "}
          {tool.available ? "available" : "on loan"}
        </p>
        <p className="mt-2 break-words">{tool.description}</p>
        <ErrorText>{error}</ErrorText>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setEditing(true)}>Edit</Button>
        <ConfirmButton
          confirmLabel="Yes, delete it"
          disabled={busy}
          onConfirm={() => submit(() => remove({ toolId: tool._id }))}
        >
          Delete
        </ConfirmButton>
      </div>
    </li>
  );
}

function ToolForm({ tool, onDone }: { tool?: Listing; onDone: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { busy, error, submit } = useSubmit();

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const fields = {
      name: String(form.get("name")),
      category: String(form.get("category")) as Category,
      condition: String(form.get("condition")) as Condition,
      description: String(form.get("description")),
    };
    const ok = await submit(() =>
      tool ? update({ toolId: tool._id, ...fields }) : create(fields),
    );
    if (ok) onDone();
  }

  return (
    <form
      onSubmit={onSubmit}
      className="mb-8 grid gap-4 rounded-lg bg-surface p-5 sm:grid-cols-2"
    >
      <div className="sm:col-span-2">
        <Field label="Name">
          <input
            name="name"
            required
            maxLength={80}
            autoFocus
            defaultValue={tool?.name}
            className={inputStyle}
          />
        </Field>
      </div>
      <Field label="Category">
        <select
          name="category"
          defaultValue={tool?.category}
          className={inputStyle}
        >
          {Object.entries(categoryLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Condition">
        <select
          name="condition"
          defaultValue={tool?.condition ?? "good"}
          className={inputStyle}
        >
          {Object.entries(conditionLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <div className="sm:col-span-2">
        <Field label="Short description">
          <textarea
            name="description"
            required
            maxLength={500}
            rows={3}
            defaultValue={tool?.description}
            className={inputStyle}
          />
        </Field>
        <ErrorText>{error}</ErrorText>
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" disabled={busy}>
          {tool ? "Save changes" : "List tool"}
        </Button>
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}
