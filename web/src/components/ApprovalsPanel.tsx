"use client";

/**
 * The approvals panel on the right of the chat page (R9, ARCH page table
 * for `/chat`): the tenant's pending approval requests — the action, its
 * input, the reason, the risk level and the role that must approve — with
 * a free-text "decided by" (prefilled `tester`), an optional note, and
 * Approve / Reject. The decision is one non-streaming request (A13): on
 * approve the action runs inside it, so the controls wait with a spinner
 * and the response is shown as the result card. A toggle widens the list
 * to the decided requests with their decision fields.
 *
 * Presentation only: `useApprovals` loads the queue and makes the
 * decision; this component holds just the two typed fields (the shared
 * "decided by" and one note per request) and the toggle.
 */

import { useId, useState } from "react";
import type { ApprovalSummary, DecisionResponse } from "@/lib/types";
import type { ApprovalsState } from "@/hooks/useApprovals";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/UploadPanel";

interface ApprovalsPanelProps {
  approvals: ApprovalsState;
  /** A decision request ended (answered or failed): the transcript may have changed. */
  onDecided: () => void;
}

/** The identity the audit records by default (ARCH requirement). */
const DEFAULT_DECIDED_BY = "tester";

const CONTROL =
  "rounded border border-neutral-500 bg-neutral-100 px-3 py-1 hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50";
const INPUT =
  "mt-1 w-full rounded border border-neutral-400 px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700";

const STATUS_STYLES: Record<ApprovalSummary["status"], string> = {
  pending: "border-amber-800 bg-amber-50 text-amber-950",
  approved: "border-green-800 bg-green-50 text-green-950",
  rejected: "border-red-800 bg-red-50 text-red-950",
  expired: "border-neutral-500 bg-neutral-100 text-neutral-950",
};

function Json({ value }: { value: unknown }) {
  return (
    <pre className="min-w-0 whitespace-pre-wrap break-all [overflow-wrap:anywhere] font-mono text-xs">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** One `dt` / `dd` pair. */
function Field({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="[overflow-wrap:anywhere]">{name}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}

/** One request, and — while it is pending — the controls that decide it. */
function Request({
  request,
  index,
  deciding,
  decidedBy,
  note,
  onNote,
  onDecide,
}: {
  request: ApprovalSummary;
  index: number;
  deciding: string | null;
  /** The audit identity typed in the panel; a request cannot be decided while it is blank. */
  decidedBy: string;
  note: string;
  onNote: (value: string) => void;
  onDecide: (decision: "approved" | "rejected") => void;
}) {
  const heading = useId();
  const noteInput = useId();
  const pending = request.status === "pending";
  // One decision at a time: every request's controls wait while one runs.
  const busy = deciding !== null;
  const pendingFields = (
    <>
      <Field name="action_input">
        <Json value={request.action_input} />
      </Field>
      <Field name="reason">{request.reason}</Field>
      <Field name="risk_level">{request.risk_level}</Field>
      <Field name="approver_role">{request.approver_role}</Field>
    </>
  );

  return (
    <li
      className="rounded border border-neutral-300 p-3"
      aria-busy={deciding === request.request_id}
    >
      <article aria-labelledby={heading} className="min-w-0 space-y-2 text-sm">
        <h3 id={heading} className="flex flex-wrap items-center gap-2 font-medium [overflow-wrap:anywhere]">
          {index + 1}. {request.action_name}
          <span
            className={`rounded border px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLES[request.status]}`}
          >
            {request.status}
          </span>
        </h3>
        <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
          <Field name="request_id">
            <span className="break-all">{request.request_id}</span>
          </Field>
          {pendingFields}
          <Field name="created_at">{request.created_at}</Field>
          {pending ? null : (
            <>
              <Field name="decided_by">{request.decided_by ?? "null"}</Field>
              <Field name="decided_at">{request.decided_at ?? "null"}</Field>
              <Field name="decision_note">{request.decision_note ?? "null"}</Field>
            </>
          )}
        </dl>
        {pending ? (
          <div role="group" aria-labelledby={heading} className="space-y-2 border-t border-neutral-200 pt-3">
            <div>
              <label htmlFor={noteInput} className="block">
                Note
              </label>
              <input
                id={noteInput}
                type="text"
                value={note}
                onChange={(event) => onNote(event.target.value)}
                autoComplete="off"
                className={INPUT}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onDecide("approved")}
                disabled={busy || decidedBy.trim() === ""}
                className="inline-flex items-center gap-2 rounded bg-blue-900 px-3 py-1 font-medium text-white hover:bg-blue-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {deciding === request.request_id ? <Spinner /> : null}
                Approve
              </button>
              <button
                type="button"
                onClick={() => onDecide("rejected")}
                disabled={busy || decidedBy.trim() === ""}
                className={CONTROL}
              >
                Reject
              </button>
            </div>
          </div>
        ) : null}
      </article>
    </li>
  );
}

/** The response of a decision, field by field. */
function ResultCard({ response, onDismiss }: { response: DecisionResponse; onDismiss: () => void }) {
  return (
    <div role="status" className="space-y-2 rounded border border-neutral-300 p-3 text-sm">
      <h3 className="font-medium">Decision result</h3>
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
        <Field name="request_id">
          <span className="break-all">{response.request_id}</span>
        </Field>
        <Field name="decision">{response.decision}</Field>
        <Field name="decided_by">{response.decided_by}</Field>
        <Field name="note">{response.note ?? "null"}</Field>
        <Field name="action_name">{response.action_name ?? "null"}</Field>
        <Field name="action_status">{response.action_status ?? "null"}</Field>
        <Field name="result">
          <Json value={response.result} />
        </Field>
        <Field name="reason">{response.reason ?? "null"}</Field>
        <Field name="record_id">{response.record_id ?? "null"}</Field>
      </dl>
      <button type="button" onClick={onDismiss} className={CONTROL}>
        Dismiss
      </button>
    </div>
  );
}

export default function ApprovalsPanel({ approvals, onDecided }: ApprovalsPanelProps) {
  const [decidedBy, setDecidedBy] = useState(DEFAULT_DECIDED_BY);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const all = approvals.view === "all";
  const busy = approvals.deciding !== null;
  const rows = approvals.approvals;

  const decide = (requestId: string, decision: "approved" | "rejected") => {
    void approvals.decide(requestId, decision, decidedBy, notes[requestId] ?? "").then(onDecided);
  };

  return (
    <section aria-labelledby="approvals-title" className="rounded border border-neutral-300 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="approvals-title" className="font-semibold">
          Approvals
        </h2>
        <button
          type="button"
          aria-pressed={all}
          onClick={() => approvals.setView(all ? "pending" : "all")}
          className={CONTROL}
        >
          {all ? "Showing pending and decided" : "Showing pending only"}
        </button>
      </div>
      <div className="mt-3 space-y-3">
        <div className="text-sm">
          <label htmlFor="decided_by" className="block">
            Decided by
          </label>
          <input
            id="decided_by"
            type="text"
            value={decidedBy}
            onChange={(event) => setDecidedBy(event.target.value)}
            autoComplete="off"
            className={INPUT}
          />
        </div>
        {approvals.listError ? <ErrorBanner text={approvals.listError} /> : null}
        {approvals.decideError ? <ErrorBanner text={approvals.decideError} /> : null}
        <div aria-busy={approvals.listLoading || busy}>
          {approvals.listLoading && rows === null ? (
            <p className="flex items-center gap-2 text-neutral-600">
              <Spinner /> Loading approvals…
            </p>
          ) : null}
          {rows !== null && rows.length === 0 ? (
            <p className="text-neutral-600">
              {all ? "No approval requests for this tenant." : "No pending approvals."}
            </p>
          ) : null}
          {rows && rows.length > 0 ? (
            <ol aria-label={all ? "Approval requests, newest first" : "Pending approvals, newest first"} className="max-h-[32rem] space-y-3 overflow-y-auto">
              {rows.map((request, index) => (
                <Request
                  key={request.request_id}
                  request={request}
                  index={index}
                  deciding={approvals.deciding}
                  decidedBy={decidedBy}
                  note={notes[request.request_id] ?? ""}
                  onNote={(value) =>
                    setNotes((current) => ({ ...current, [request.request_id]: value }))
                  }
                  onDecide={(decision) => decide(request.request_id, decision)}
                />
              ))}
            </ol>
          ) : null}
        </div>
        {approvals.result ? (
          <ResultCard response={approvals.result.response} onDismiss={approvals.dismissResult} />
        ) : null}
      </div>
    </section>
  );
}
