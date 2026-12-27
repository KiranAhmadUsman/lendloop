"use client";

import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState, type ReactNode } from "react";
import { api } from "../../convex/_generated/api";
import { useMe } from "@/components/account";
import {
  Button,
  ConfirmButton,
  ErrorText,
  List,
  PageTitle,
} from "@/components/ui";
import { formatRange, localDay, timeAgo } from "@/lib/dates";
import { statusLabels } from "@/lib/labels";
import { useNow } from "@/lib/use-now";
import { useSubmit } from "@/lib/use-submit";

type Loan = FunctionReturnType<typeof api.loans.incoming>[number];

const activityLabels = {
  loan_update: {
    queued: "Notification waiting to be sent",
    sending: "Sending notification",
    sent: "Notification sent",
    failed: "Notification not sent",
  },
  overdue_reminder: {
    queued: "Reminder waiting to be sent",
    sending: "Sending reminder",
    sent: "Reminder sent",
    failed: "Reminder not sent",
  },
};

function Activity({ activity }: { activity: NonNullable<Loan["activity"]> }) {
  const now = useNow();
  return (
    <p className="mt-1 text-sm text-muted">
      {activityLabels[activity.kind][activity.state]}{" "}
      {timeAgo(activity.at, now)}
    </p>
  );
}

function LoanRow({
  loan,
  people,
  actions,
  error,
}: {
  loan: Loan;
  people: string;
  actions?: ReactNode;
  error?: string | null;
}) {
  const [today] = useState(() => localDay());
  const overdue = loan.status === "approved" && loan.endDate < today;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-5">
      <div className="min-w-0 flex-1 basis-64">
        <h2 className="break-words text-lg font-semibold">{loan.toolName}</h2>
        <p className="text-sm text-muted">{people}</p>
        <p className="mt-1">{formatRange(loan.startDate, loan.endDate)}</p>
        <p
          className={`mt-1 text-sm font-medium ${overdue ? "text-danger" : ""}`}
        >
          {overdue ? "Overdue" : statusLabels[loan.status]}
        </p>
        {loan.activity && <Activity activity={loan.activity} />}
        <ErrorText>{error}</ErrorText>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </li>
  );
}

export function MyRequests() {
  const loans = useQuery(api.loans.myRequests);
  return (
    <>
      <PageTitle title="My requests" />
      {loans === undefined ? (
        <p className="text-muted">Loading your requests…</p>
      ) : loans.length === 0 ? (
        <p className="text-muted">
          You haven&apos;t asked to borrow anything yet.
        </p>
      ) : (
        <List>
          {loans.map((loan) => (
            <MyRequestRow key={loan._id} loan={loan} />
          ))}
        </List>
      )}
    </>
  );
}

function MyRequestRow({ loan }: { loan: Loan }) {
  const cancel = useMutation(api.loans.cancel);
  const { busy, error, submit } = useSubmit();
  return (
    <LoanRow
      loan={loan}
      people={`From ${loan.ownerName}`}
      error={error}
      actions={
        loan.status === "pending" && (
          <ConfirmButton
            confirmLabel="Yes, cancel it"
            disabled={busy}
            onConfirm={() => submit(() => cancel({ loanId: loan._id }))}
          >
            Cancel request
          </ConfirmButton>
        )
      }
    />
  );
}

export function IncomingRequests() {
  const loans = useQuery(api.loans.incoming);
  return (
    <>
      <PageTitle title="Incoming requests" />
      {loans === undefined ? (
        <p className="text-muted">Loading requests…</p>
      ) : loans.length === 0 ? (
        <p className="text-muted">Nobody has asked for your tools yet.</p>
      ) : (
        <List>
          {loans.map((loan) => (
            <IncomingRow key={loan._id} loan={loan} />
          ))}
        </List>
      )}
    </>
  );
}

function IncomingRow({ loan }: { loan: Loan }) {
  const respond = useMutation(api.loans.respond);
  const markReturned = useMutation(api.loans.markReturned);
  const { busy, error, submit } = useSubmit();
  const loanId = loan._id;
  return (
    <LoanRow
      loan={loan}
      people={`For ${loan.borrowerName}`}
      error={error}
      actions={
        loan.status === "pending" ? (
          <>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => submit(() => respond({ loanId, approve: true }))}
            >
              Approve
            </Button>
            <Button
              disabled={busy}
              onClick={() => submit(() => respond({ loanId, approve: false }))}
            >
              Decline
            </Button>
          </>
        ) : (
          loan.status === "approved" && (
            <Button
              disabled={busy}
              onClick={() => submit(() => markReturned({ loanId }))}
            >
              Mark returned
            </Button>
          )
        )
      }
    />
  );
}

export function AllLoans() {
  const me = useMe();
  if (me.role !== "admin") return <p>This page is for admins only.</p>;
  return <AllLoansList />;
}

function AllLoansList() {
  const { results, status, loadMore } = usePaginatedQuery(
    api.loans.listAll,
    {},
    { initialNumItems: 20 },
  );
  return (
    <>
      <AutomationProblems />
      <PageTitle title="All loans" />
      <p className="mb-6 text-muted">
        To remove a listing or mark a Trusted Lender, use the admin buttons
        under Browse.
      </p>
      {status === "LoadingFirstPage" ? (
        <p className="text-muted">Loading loans…</p>
      ) : results.length === 0 ? (
        <p className="text-muted">No loans yet.</p>
      ) : (
        <List>
          {results.map((loan) => (
            <LoanRow
              key={loan._id}
              loan={loan}
              people={`${loan.ownerName} to ${loan.borrowerName}`}
            />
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

type Failed = FunctionReturnType<
  typeof api.notifications.problems
>["failed"][number];

/** Failed messages and n8n runs, so nothing fails without anyone knowing. */
function AutomationProblems() {
  const problems = useQuery(api.notifications.problems);
  const now = useNow();
  if (!problems) return null;
  const { failed, errors } = problems;
  if (failed.length === 0 && errors.length === 0) return null;
  return (
    <section className="mb-12">
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">
        Automation problems
      </h1>
      <List>
        {failed.map((note) => (
          <FailedRow key={note._id} note={note} now={now} />
        ))}
        {errors.map((error) => (
          <li key={error._id} className="py-4">
            <p className="font-semibold">{error.workflow} stopped in n8n</p>
            <p className="break-words text-sm text-muted">
              {error.message}, {timeAgo(error.at, now)}
            </p>
          </li>
        ))}
      </List>
    </section>
  );
}

function FailedRow({ note, now }: { note: Failed; now: number }) {
  const retry = useMutation(api.notifications.retry);
  const { busy, error, submit } = useSubmit();
  const reminder = note.kind === "overdue_reminder";
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-4">
      <div className="min-w-0 flex-1 basis-64">
        <p className="break-words font-semibold">
          {reminder ? "Reminder" : "Notification"} for {note.toolName} not sent
        </p>
        <p className="text-sm text-muted">
          {note.error}, {timeAgo(note.at, now)}
          {reminder && ". The next daily run tries again."}
        </p>
        <ErrorText>{error}</ErrorText>
      </div>
      {!reminder && (
        <Button
          disabled={busy}
          onClick={() => submit(() => retry({ id: note._id }))}
        >
          Try again
        </Button>
      )}
    </li>
  );
}
