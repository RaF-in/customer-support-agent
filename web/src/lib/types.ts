/**
 * Mirrors of the FastAPI response models and the `TurnEvent` wire contract
 * (ARCH-test-frontend: "API Contracts", "TurnEvent"). Nothing here is
 * computed — every field name and value is spelled the way the backend
 * spells it, so a response can be read straight off the page. When a
 * backend model changes, change its mirror here.
 */

// --- Enums (src/app/domain/enums.py, src/app/graphs/base/state.py) ---------

export type DocumentStatus = "pending" | "processing" | "ready" | "failed";

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";

export type ActionStatus = "succeeded" | "failed";

export type TurnOutcome = "direct" | "clarify" | "workflow" | "multi_workflow";

export type MessageRole = "user" | "assistant";

export type MessageKind = "text" | "workflow_outcome" | "plan";

export type WorkflowStatus =
  | "completed"
  | "pending_approval"
  | "rejected"
  | "failed";

// --- Endpoints (ARCH "existing endpoints the frontend consumes") ----------

/** `POST /documents` — terminal upload result. */
export interface UploadResponse {
  document_id: string;
  status: DocumentStatus;
  reason: string | null;
  flags: Record<string, unknown>;
  num_chunks: number;
}

/** `GET /documents` list item. */
export interface DocumentSummary {
  document_id: string;
  filename: string;
  status: DocumentStatus;
  reason: string | null;
  flags: Record<string, unknown>;
  created_at: string;
}

/** `GET /documents/{id}`. */
export interface DocumentDetail {
  document_id: string;
  tenant_id: string;
  filename: string;
  content_hash: string;
  status: DocumentStatus;
  reason: string | null;
  flags: Record<string, unknown>;
  num_chunks: number;
  created_at: string;
  updated_at: string;
}

/** `POST /search` hit. */
export interface SearchHit {
  content: string;
  document_id: string;
  score: number;
  metadata: Record<string, unknown>;
}

/** `GET /approvals` list item. */
export interface ApprovalSummary {
  request_id: string;
  action_name: string;
  action_input: Record<string, unknown>;
  reason: string;
  risk_level: string;
  approver_role: string;
  status: ApprovalStatus;
  decision_note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

/** `POST /approvals/{request_id}/decision` body. */
export interface DecisionRequest {
  decision: "approved" | "rejected";
  decided_by: string;
  note?: string;
}

/** `POST /approvals/{request_id}/decision` response. */
export interface DecisionResponse {
  request_id: string;
  decision: string;
  decided_by: string;
  note: string | null;
  action_name: string | null;
  action_status: ActionStatus | null;
  result: Record<string, unknown> | null;
  reason: string | null;
  record_id: string | null;
}

/** `GET /conversations/{id}/messages` row. */
export interface MessageOut {
  seq: number;
  role: MessageRole;
  kind: MessageKind;
  content: string;
  created_at: string;
  pending_request_id: string | null;
  data: Record<string, unknown> | null;
}

/** `GET /conversations/{id}/messages`. */
export interface TranscriptResponse {
  conversation_id: string;
  messages: MessageOut[];
}

/** The non-streaming turn response (`TurnResponse`) — kept for completeness;
 * the chat page never calls the endpoint that returns it. */
export interface TurnResponse {
  conversation_id: string;
  message_id: string;
  reply: string;
  outcome: TurnOutcome;
  workflow: string | null;
}

// --- Turn events (SSE: `event: <name>` + `data: <one-line JSON>`) ---------

export interface PlanStep {
  number: number;
  workflow: string;
  input: Record<string, unknown>;
}

export type TurnEvent =
  | { event: "accepted"; conversation_id: string }
  | { event: "route"; outcome: TurnOutcome; workflow: string | null }
  | {
      event: "plan";
      attempts: number;
      valid: boolean;
      exhausted: boolean;
      steps: PlanStep[];
    }
  | { event: "workflow_started"; workflow: string; step?: number }
  | {
      event: "workflow_finished";
      workflow: string;
      step?: number;
      status: WorkflowStatus;
    }
  | {
      event: "approval_pending";
      workflow: string;
      step?: number;
      request_id: string;
    }
  | { event: "reply_delta"; text: string }
  | {
      event: "done";
      conversation_id: string;
      message_id: string;
      reply: string;
      outcome: TurnOutcome;
      workflow: string | null;
      pending_request_id: string | null;
    }
  | { event: "error"; detail: string };

export type TurnEventName = TurnEvent["event"];
