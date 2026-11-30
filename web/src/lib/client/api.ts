/**
 * The typed client — the only browser code that issues requests (ARCH
 * Module Boundaries). Every call goes to the Next.js BFF at
 * `/api/tenants/{tenantId}/...`, which relays it to FastAPI unchanged.
 *
 * Errors (R10): every non-2xx response is thrown as one `ApiError` carrying
 * the status and the backend's `detail`, and `errorText` is the single
 * place that turns a failure into the inline text a page shows. No retries.
 *
 * Streams: a turn's endpoint answers either an HTTP error (thrown as
 * `ApiError` from the loop's first step, since nothing is sent before the
 * iteration starts) or `text/event-stream`. How a stream *ended* is not an
 * error here: it is the last item the loop yields (`SseEnd`).
 */

import { readSse, type SseEnd } from "./sse";
import type {
  ApprovalStatus,
  ApprovalSummary,
  DecisionRequest,
  DecisionResponse,
  DocumentDetail,
  DocumentSummary,
  SearchHit,
  TranscriptResponse,
  TurnEvent,
  TurnEventName,
  UploadResponse,
} from "../types";

const BASE = "/api/tenants";

/** The BFF's answer when FastAPI cannot be reached. */
const BAD_GATEWAY = 502;

/** A failed request: `status` 0 means the request itself did not complete. */
export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(errorText({ status, detail }));
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

/**
 * The inline text for one failure: `HTTP <status> — <detail>`; the BFF's
 * own 502 reads "backend unreachable"; a request that never completed
 * shows its reason alone.
 */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0 || error.status === BAD_GATEWAY) return error.detail;
    return `HTTP ${error.status} — ${error.detail}`;
  }
  return error instanceof Error ? error.message : String(error);
}

function tenantBase(tenantId: string): string {
  return `${BASE}/${encodeURIComponent(tenantId)}`;
}

// FastAPI error bodies: `{"detail": "..."}` for HTTPException, a list of
// `{loc, msg, type}` items for validation errors.
function describe(body: unknown): string {
  if (typeof body === "string") return body;
  if (Array.isArray(body)) {
    return body
      .map((item) =>
        item && typeof item === "object" && "msg" in item
          ? describe((item as { msg: unknown }).msg)
          : JSON.stringify(item),
      )
      .join("; ");
  }
  if (body && typeof body === "object" && "detail" in body) {
    return describe((body as { detail: unknown }).detail);
  }
  return body === undefined ? "" : JSON.stringify(body);
}

async function failure(response: Response): Promise<ApiError> {
  let detail = "";
  try {
    detail = describe(await response.json());
  } catch {
    // Not JSON (a proxy's HTML error page) — the status line stands in.
  }
  return new ApiError(
    response.status,
    detail || response.statusText || "request failed",
  );
}

async function send(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, { cache: "no-store", ...init });
  } catch (error) {
    // The BFF itself did not answer (it is down, or the connection dropped).
    throw new ApiError(
      0,
      error instanceof Error ? error.message : "request failed",
    );
  }
  if (!response.ok) throw await failure(response);
  return response;
}

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const response = await send(path, init);
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

function json(body: unknown): Pick<RequestInit, "headers" | "body"> {
  return {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

// --- Documents -------------------------------------------------------------

/** `GET /documents` — newest first. */
export function listDocuments(tenantId: string): Promise<DocumentSummary[]> {
  return call(`${tenantBase(tenantId)}/documents`, { method: "GET" });
}

/** `GET /documents/{id}` — 404 when unknown or another tenant's. */
export function getDocument(tenantId: string, documentId: string): Promise<DocumentDetail> {
  return call(`${tenantBase(tenantId)}/documents/${encodeURIComponent(documentId)}`, {
    method: "GET",
  });
}

/** `POST /documents` — multipart, field `file`; synchronous to a terminal status. */
export function uploadDocument(tenantId: string, file: File): Promise<UploadResponse> {
  const form = new FormData();
  form.append("file", file);
  return call(`${tenantBase(tenantId)}/documents`, { method: "POST", body: form });
}

/** `DELETE /documents/{id}` — 204, idempotent. */
export function deleteDocument(tenantId: string, documentId: string): Promise<void> {
  return call(`${tenantBase(tenantId)}/documents/${encodeURIComponent(documentId)}`, {
    method: "DELETE",
  });
}

/** `POST /search` — `top_k` is 1..100 on the backend. */
export function search(tenantId: string, query: string, topK = 10): Promise<SearchHit[]> {
  return call(`${tenantBase(tenantId)}/search`, {
    method: "POST",
    ...json({ query, top_k: topK }),
  });
}

// --- Approvals -------------------------------------------------------------

/** `GET /approvals` — newest first; `status` filters (e.g. `"pending"`). */
export function listApprovals(
  tenantId: string,
  status?: ApprovalStatus,
): Promise<ApprovalSummary[]> {
  const query = status ? `?status=${encodeURIComponent(status)}` : "";
  return call(`${tenantBase(tenantId)}/approvals${query}`, { method: "GET" });
}

/** `POST /approvals/{request_id}/decision` — on approve the action runs inside this request. */
export function decide(
  tenantId: string,
  requestId: string,
  body: DecisionRequest,
): Promise<DecisionResponse> {
  return call(
    `${tenantBase(tenantId)}/approvals/${encodeURIComponent(requestId)}/decision`,
    { method: "POST", ...json(body) },
  );
}

// --- Conversations ---------------------------------------------------------

/** `GET /conversations/{id}/messages` — the transcript, chronological. */
export function getTranscript(
  tenantId: string,
  conversationId: string,
): Promise<TranscriptResponse> {
  return call(
    `${tenantBase(tenantId)}/conversations/${encodeURIComponent(conversationId)}/messages`,
    { method: "GET" },
  );
}

const EVENT_NAMES: ReadonlySet<string> = new Set<TurnEventName>([
  "accepted",
  "route",
  "plan",
  "workflow_started",
  "workflow_finished",
  "approval_pending",
  "reply_delta",
  "done",
  "error",
]);

/** One event of a streamed turn: the parsed typed event and the raw `data:` JSON. */
export interface TurnStreamEvent {
  kind: "event";
  event: TurnEvent;
  raw: string;
}

export type TurnStreamItem = TurnStreamEvent | SseEnd;

/**
 * One wire block as a typed event. The wire form is `event: <name>` then
 * `data: <JSON>` (ARCH TurnEvent): the name is the `event:` line, and the
 * `data:` object holds that event's fields and nothing else — so the typed
 * event is the name plus the fields. `raw` is the `data:` line's JSON as it
 * arrived.
 */
function parseEvent(item: { event: string; data: string }): TurnStreamEvent {
  let parsed: unknown;
  try {
    parsed = JSON.parse(item.data);
  } catch (error) {
    throw new Error(`malformed data for event "${item.event}": ${item.data}`, {
      cause: error,
    });
  }
  if (!parsed || typeof parsed !== "object" || !EVENT_NAMES.has(item.event)) {
    throw new Error(`unexpected event on the turn stream: ${item.event}`);
  }
  return {
    kind: "event",
    event: { event: item.event, ...(parsed as object) } as TurnEvent,
    raw: item.data,
  };
}

/**
 * `POST /conversations/stream` — start a conversation and stream its first
 * turn. `userId` is the caller-asserted `X-User-Id`, sent only when given.
 *
 * Events arrive as they are produced. The last item always reports how the
 * stream ended (`SseEnd`): what an end without `done` / `error` means is
 * the page's decision.
 */
export function streamStartConversation(
  tenantId: string,
  message: string,
  userId?: string,
): AsyncGenerator<TurnStreamItem, void, void> {
  return streamTurn(`${tenantBase(tenantId)}/conversations/stream`, message, userId);
}

/** `POST /conversations/{id}/messages/stream` — one turn on an existing conversation. */
export function streamSendMessage(
  tenantId: string,
  conversationId: string,
  message: string,
): AsyncGenerator<TurnStreamItem, void, void> {
  return streamTurn(
    `${tenantBase(tenantId)}/conversations/${encodeURIComponent(conversationId)}/messages/stream`,
    message,
  );
}

async function* streamTurn(
  path: string,
  message: string,
  userId?: string,
): AsyncGenerator<TurnStreamItem, void, void> {
  const response = await send(path, {
    method: "POST",
    // The browser reads the stream itself, so its compressed and buffered
    // forms are of no use here.
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      ...(userId ? { "X-User-Id": userId } : {}),
    },
    body: JSON.stringify({ message }),
  });
  if (!response.body) throw new Error("the turn stream opened without a body");
  for await (const item of readSse(response.body)) {
    if (item.kind === "end") {
      yield item;
      return;
    }
    yield parseEvent(item);
  }
}
