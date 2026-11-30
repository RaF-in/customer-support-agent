"use client";

/**
 * The chat page's state (ARCH Module Boundaries: hooks call
 * `lib/client/api.ts`; components never do). One hook holds the open
 * conversation — its transcript, the turn in flight, the progress strip
 * and the raw event log — and reads a turn's Server-Sent Events stream.
 *
 * The hook is scoped to one tenant and user id: the page remounts it with
 * `key` when either changes, so the conversation starts over and whatever
 * was still arriving for the previous one lands on an unmounted hook.
 *
 * One turn at a time. Its events are applied as they arrive (ARCH
 * "Client-side turn state"):
 *
 * - `accepted` names the conversation — the page URL gets the id at once,
 *   so a reload leads back to it;
 * - `route` / `plan` / `workflow_*` / `approval_pending` are progress;
 * - `reply_delta` grows the reply;
 * - `done` replaces the reply with the stored one (A8 — the stored reply
 *   wins) and reloads the transcript;
 * - `error` fails the turn.
 *
 * A stream that ends without `done` or `error` is a lost connection (the
 * BFF cannot change an already-sent status when the backend dies): the
 * turn is shown as failed with a way to reload the transcript, because it
 * may still finish server-side (A7). Nothing retries and nothing resumes
 * on its own.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  errorText,
  getTranscript,
  streamSendMessage,
  streamStartConversation,
} from "@/lib/client/api";
import type { TranscriptResponse, TurnEvent } from "@/lib/types";

/** The events the progress strip shows — everything but the envelope and the reply. */
export type ProgressEvent = Extract<
  TurnEvent,
  { event: "route" | "plan" | "workflow_started" | "workflow_finished" | "approval_pending" }
>;

export interface ProgressEntry {
  /** The conversation's turn (1, 2, …) the event belongs to. */
  turn: number;
  event: ProgressEvent;
}

/** One line of the raw event log: a turn's opening message, or one event as it arrived. */
export type LogEntry =
  | { kind: "turn"; turn: number; message: string }
  | { kind: "event"; turn: number; name: string; data: string };

/**
 * What the page shows for the latest turn besides the stored transcript.
 * While a turn runs its two rows are not in the transcript yet — they are
 * committed with the turn — so they are shown from the stream.
 */
export type TurnState =
  | { status: "idle" }
  /** Running: `reply` is the text accumulated from `reply_delta`. */
  | { status: "streaming"; message: string; reply: string }
  /**
   * Failed: before the stream opened (an HTTP error), by an `error` event,
   * or because the connection dropped (`lost` — the turn may still finish
   * on the server, so the transcript can be reloaded).
   */
  | { status: "failed"; message: string; reply: string; error: string; lost: boolean }
  /**
   * `done` arrived and the transcript does not hold the turn's rows yet:
   * `reply` is the stored reply.
   */
  | {
      status: "stored";
      message: string;
      reply: string;
      messageId: string;
      pendingRequestId: string | null;
    };

/** A turn as the page shows it besides the stored transcript. */
export type ShownTurn = Exclude<TurnState, { status: "idle" }>;

export interface ChatStreamState {
  /** The open conversation; `null` until the URL names one. */
  conversationId: string | null;
  /** The open conversation's last loaded rows; `null` until one loads. */
  transcript: TranscriptResponse | null;
  /** A transcript request is in flight (a reload, or the first load). */
  transcriptLoading: boolean;
  /** Why the latest transcript request failed, once it has. */
  transcriptError: string | null;
  /** Load the open conversation's transcript again (does nothing before there is one). */
  reloadTranscript: () => void;
  /** Forget the open conversation: transcript, turn, progress and log all go. */
  newConversation: () => void;
  turn: TurnState;
  /** The last 200 progress events of the conversation, oldest first. */
  progress: ProgressEntry[];
  /** Every raw event of the conversation, oldest first. */
  log: LogEntry[];
  /** Start the conversation, or send one more message to it. */
  send: (message: string) => Promise<void>;
  /**
   * How many turns of this page session ended waiting on an approval. It
   * changes exactly when a turn pauses, so whatever shows the approval
   * queue can reload then.
   */
  approvalTurns: number;
}

/** The progress strip's cap (ARCH "Client-side turn state"). */
const PROGRESS_CAP = 200;

const IDLE: TurnState = { status: "idle" };

// --- The open conversation's id, kept in the page URL ----------------------
//
// `/chat?c=<id>` (ARCH: the conversation id is kept in the page URL, so
// reopening shows what the server persisted). The URL is written when a
// conversation is opened and never causes a page reload. It is read
// through `useSyncExternalStore`, like the tenant: nothing is stored on
// the server, so the first browser render after hydration reads it.
//
// The URL alone cannot say *whose* conversation it names — the tenant and
// user id are typed in the top bar. So this tab remembers the identity it
// last showed the URL's conversation for (`owner`): a page opened or
// reloaded on `/chat?c=<id>` adopts it for the current identity, and after
// the tenant or user id changes it is another identity's conversation,
// which the hook clears from the URL (ARCH page behaviour: changing the
// tenant or user id clears the current conversation). It is kept here
// rather than in `history.state`, which the Next.js router rewrites on
// every router state change.
let owner: string | undefined;
const urlListeners = new Set<() => void>();

function subscribeToUrl(listener: () => void): () => void {
  urlListeners.add(listener);
  return () => {
    urlListeners.delete(listener);
  };
}

function urlConversationId(): string | null {
  return new URL(window.location.href).searchParams.get("c");
}

/** Show (or clear) the conversation in the URL for `identity` and tell the readers. */
function writeConversationId(identity: string, conversationId: string | null): void {
  owner = identity;
  window.history.replaceState(
    null,
    "",
    conversationId === null
      ? "/chat"
      : `/chat?c=${encodeURIComponent(conversationId)}`,
  );
  for (const listener of urlListeners) listener();
}

function lostText(error: unknown): string {
  const reason =
    error === undefined
      ? "the stream closed"
      : `the connection failed (${
          error instanceof Error ? error.message : String(error)
        })`;
  return `Connection lost — ${reason} before the turn finished. The turn may still complete on the server: reload the transcript to see what was stored.`;
}

export function useChatStream(tenantId: string, userId: string): ChatStreamState {
  const identity = `${tenantId}\n${userId}`;

  // The conversation the URL names, if it is this identity's. There is
  // none while the tenant is blank: the first browser render still sees
  // the tenant as blank (the stored value is read right after hydration).
  const readConversationId = useCallback((): string | null => {
    if (tenantId === "") return null;
    const conversationId = urlConversationId();
    if (conversationId === null) return null;
    // No owner yet: the tab was just opened on this URL.
    return owner === undefined || owner === identity ? conversationId : null;
  }, [tenantId, identity]);
  const conversationId = useSyncExternalStore(
    subscribeToUrl,
    readConversationId,
    () => null,
  );

  useEffect(() => {
    // Nothing to claim before the tenant is known.
    if (tenantId === "") return;
    const opened = urlConversationId();
    if (opened === null) return;
    if (owner === undefined) {
      // Adopt the URL's conversation for this identity.
      owner = identity;
    } else if (owner !== identity) {
      writeConversationId(identity, null);
    }
  }, [tenantId, identity]);

  const [transcript, setTranscript] = useState<TranscriptResponse | null>(null);
  // Bumped to load the transcript again.
  const [revision, setRevision] = useState(0);
  // How the latest transcript request ended: which one, and its error.
  const [settled, setSettled] = useState<{
    conversationId: string;
    revision: number;
    error: string | null;
  } | null>(null);
  const [turn, setTurn] = useState<TurnState>(IDLE);
  const [progress, setProgress] = useState<ProgressEntry[]>([]);
  const [log, setLog] = useState<LogEntry[]>([]);
  // Counted up whenever a turn ends waiting on an approval.
  const [approvalTurns, setApprovalTurns] = useState(0);

  // The number of the conversation's latest turn (its place among the
  // user's messages); the turn in flight is the next one.
  const turnCount = useRef(0);
  // The stream of the turn in flight, if any (left by a reader that unmounts).
  const stream = useRef<AsyncGenerator<unknown, void, void> | null>(null);
  // False once the hook unmounts: the stream reader stops at its next event.
  const alive = useRef(false);

  // The transcript loads when a conversation is opened and after each
  // reload (ARCH "Performance": no polling). Only the latest request may
  // write its result — an older one is retired by the cleanup below.
  useEffect(() => {
    if (conversationId === null) return;
    let retired = false;
    getTranscript(tenantId, conversationId).then(
      (rows) => {
        if (retired) return;
        setTranscript(rows);
        setSettled({ conversationId, revision, error: null });
        // A turn is numbered by its place in the conversation: the page
        // may have been reopened on a conversation that already has turns.
        turnCount.current = Math.max(
          turnCount.current,
          rows.messages.filter((message) => message.role === "user").length,
        );
        // The transcript now says what the turn stored: what the stream
        // showed for it goes — unless a newer turn is already streaming.
        setTurn((current) => (current.status === "streaming" ? current : IDLE));
      },
      (error: unknown) => {
        if (retired) return;
        // Rows already shown stay; the banner says the reload failed.
        setSettled({ conversationId, revision, error: errorText(error) });
      },
    );
    return () => {
      retired = true;
    };
  }, [tenantId, conversationId, revision]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // Closing this page's reader cancels nothing server-side: the turn
      // runs as its own task and commits (A7).
      void stream.current?.return(undefined);
    };
  }, []);

  const settledHere =
    settled !== null &&
    settled.conversationId === conversationId &&
    settled.revision === revision
      ? settled
      : null;

  const reloadTranscript = useCallback(() => {
    setRevision((current) => current + 1);
  }, []);

  const newConversation = useCallback(() => {
    writeConversationId(identity, null);
    setTranscript(null);
    setSettled(null);
    setTurn(IDLE);
    setProgress([]);
    setLog([]);
    setApprovalTurns(0);
  }, [identity]);

  const send = useCallback(
    async (message: string) => {
      // One turn at a time; a blank tenant sends nothing.
      if (tenantId === "" || stream.current !== null) return;
      const target = conversationId;
      const number = turnCount.current + 1;
      turnCount.current = number;
      setTurn({ status: "streaming", message, reply: "" });
      setLog((entries) => [...entries, { kind: "turn", turn: number, message }]);

      // Whether `done` or `error` arrived: the stream may end only after one of them.
      let terminal = false;

      const running =
        target === null
          ? // The owner is bound on a conversation's first message only.
            streamStartConversation(tenantId, message, userId || undefined)
          : streamSendMessage(tenantId, target, message);
      stream.current = running;
      try {
        for await (const item of running) {
          // The hook unmounted (the tenant or user id changed, or the page
          // was left): stop reading.
          if (!alive.current) break;
          if (item.kind === "end") {
            if (!terminal) {
              // What arrived is kept: it says how far the turn got.
              const error = lostText(
                item.reason === "closed" ? undefined : item.error,
              );
              setTurn((current) => ({
                status: "failed",
                message,
                reply: current.status === "streaming" ? current.reply : "",
                error,
                lost: true,
              }));
            }
            break;
          }
          const { event, raw } = item;
          setLog((entries) => [
            ...entries,
            { kind: "event", turn: number, name: event.event, data: raw },
          ]);
          switch (event.event) {
            case "accepted":
              writeConversationId(identity, event.conversation_id);
              break;
            case "route":
            case "plan":
            case "workflow_started":
            case "workflow_finished":
            case "approval_pending":
              setProgress((entries) =>
                [...entries, { turn: number, event }].slice(-PROGRESS_CAP),
              );
              break;
            case "reply_delta":
              setTurn((current) =>
                current.status === "streaming"
                  ? { ...current, reply: current.reply + event.text }
                  : current,
              );
              break;
            case "done":
              terminal = true;
              // The turn stopped for a human: a new request is in the queue.
              if (event.pending_request_id !== null) {
                setApprovalTurns((count) => count + 1);
              }
              // The stored reply is authoritative over the pieces (A8).
              setTurn({
                status: "stored",
                message,
                reply: event.reply,
                messageId: event.message_id,
                pendingRequestId: event.pending_request_id,
              });
              reloadTranscript();
              break;
            case "error":
              terminal = true;
              setTurn({
                status: "failed",
                message,
                reply: "",
                error: `Error event — ${event.detail}`,
                lost: false,
              });
              break;
          }
        }
      } catch (error) {
        // The stream never opened: an HTTP error (422 bad message, 404
        // unknown conversation, 502 backend unreachable) or a request
        // that did not complete.
        if (alive.current) {
          setTurn({
            status: "failed",
            message,
            reply: "",
            error: errorText(error),
            lost: false,
          });
        }
      } finally {
        stream.current = null;
      }
    },
    [tenantId, userId, conversationId, identity, reloadTranscript],
  );

  return {
    conversationId,
    transcript,
    transcriptLoading: conversationId !== null && settledHere === null,
    transcriptError: settledHere?.error ?? null,
    reloadTranscript,
    newConversation,
    turn,
    progress,
    log,
    send,
    approvalTurns,
  };
}
