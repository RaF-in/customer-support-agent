"use client";

/**
 * The approvals panel's state (ARCH Module Boundaries: hooks call
 * `lib/client/api.ts`; components never do). One hook holds the tenant's
 * approval queue — pending only, or every request — and the decision
 * being made.
 *
 * The list loads on page open, after a decision, and when a turn of the
 * conversation ends waiting on an approval (`turnsAwaitingApproval` — the
 * page counts them), so a request a turn just created can be decided at
 * once (ARCH "Performance": no polling). A decision is one non-streaming request (A13): on approve
 * the action runs inside it, so the request can take a while — the panel
 * shows it as in flight and shows the response when it lands. Only one
 * decision is made at a time, and a failure is shown inline with its
 * status; nothing retries.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { decide, errorText, listApprovals } from "@/lib/client/api";
import type { ApprovalStatus, ApprovalSummary, DecisionResponse } from "@/lib/types";

/** Which requests the panel lists. */
export type ApprovalsView = "pending" | "all";

export interface ApprovalsState {
  tenantId: string;
  view: ApprovalsView;
  setView: (view: ApprovalsView) => void;
  /** The listed requests; `null` until the list loads. */
  approvals: ApprovalSummary[] | null;
  /** A list request is in flight. */
  listLoading: boolean;
  listError: string | null;
  /** Load the list again. */
  reload: () => void;

  /** The request whose decision is in flight, if any. */
  deciding: string | null;
  /** Why the latest decision failed, once it has. */
  decideError: string | null;
  /** The response of the latest decision that succeeded, and its request. */
  result: { requestId: string; response: DecisionResponse } | null;
  dismissResult: () => void;
  decide: (
    requestId: string,
    decision: "approved" | "rejected",
    decidedBy: string,
    note: string,
  ) => Promise<void>;
}

interface Settled {
  view: ApprovalsView;
  revision: number;
  turns: number;
  error: string | null;
}

export function useApprovals(
  tenantId: string,
  turnsAwaitingApproval = 0,
): ApprovalsState {
  const [view, setViewState] = useState<ApprovalsView>("pending");
  // Bumped to load the list again.
  const [revision, setRevision] = useState(0);
  // The rows of the list request that last succeeded, and which one it was.
  const [list, setList] = useState<{ view: ApprovalsView; revision: number; turns: number; rows: ApprovalSummary[] } | null>(null);
  // How the latest list request ended.
  const [settled, setSettled] = useState<Settled | null>(null);

  const [deciding, setDeciding] = useState<string | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);
  const [result, setResult] = useState<{ requestId: string; response: DecisionResponse } | null>(null);

  // One decision at a time, whatever the caller does.
  const decisionInFlight = useRef(false);

  // Only the latest list request may write its result.
  useEffect(() => {
    if (tenantId === "") return;
    let retired = false;
    const status: ApprovalStatus | undefined = view === "pending" ? "pending" : undefined;
    listApprovals(tenantId, status).then(
      (rows) => {
        if (retired) return;
        setList({ view, revision, turns: turnsAwaitingApproval, rows });
        setSettled({ view, revision, turns: turnsAwaitingApproval, error: null });
      },
      (error: unknown) => {
        if (retired) return;
        setSettled({ view, revision, turns: turnsAwaitingApproval, error: errorText(error) });
      },
    );
    return () => {
      retired = true;
    };
  }, [tenantId, view, revision, turnsAwaitingApproval]);

  // Whether a finished request is the one in force.
  const inForce = (request: { view: ApprovalsView; revision: number; turns: number }) =>
    request.view === view &&
    request.revision === revision &&
    request.turns === turnsAwaitingApproval;
  const settledHere = settled !== null && inForce(settled) ? settled : null;
  // The rows belong to the list request in force only once it has succeeded.
  const rows = list !== null && inForce(list) ? list.rows : null;

  const setView = useCallback((next: ApprovalsView) => {
    setViewState(next);
  }, []);

  const reload = useCallback(() => {
    setRevision((current) => current + 1);
  }, []);

  const dismissResult = useCallback(() => {
    setResult(null);
  }, []);

  const decideOne = useCallback(
    async (requestId: string, decision: "approved" | "rejected", decidedBy: string, note: string) => {
      if (tenantId === "" || decisionInFlight.current) return;
      decisionInFlight.current = true;
      setDeciding(requestId);
      setDecideError(null);
      // The note is optional: an empty one is not sent.
      const body = { decision, decided_by: decidedBy, ...(note.trim() ? { note } : {}) };
      try {
        const response = await decide(tenantId, requestId, body);
        setResult({ requestId, response });
      } catch (error) {
        setDecideError(errorText(error));
      } finally {
        decisionInFlight.current = false;
        setDeciding(null);
        // The queue moved on whatever happened (a 409 means another
        // caller decided it): the list is read again.
        reload();
      }
    },
    [tenantId, reload],
  );

  return {
    tenantId,
    view,
    setView,
    approvals: rows,
    listLoading: tenantId !== "" && rows === null && !settledHere?.error,
    listError: settledHere?.error ?? null,
    reload,
    deciding,
    decideError,
    result,
    dismissResult,
    decide: decideOne,
  };
}
