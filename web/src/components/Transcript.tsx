"use client";

/**
 * The conversation's transcript (ARCH page table for `/chat`): the stored
 * rows of `GET /conversations/{id}/messages`, and — while a turn runs,
 * and until the transcript holds its rows — the turn itself.
 *
 * Text rows are bubbles. `plan` and `workflow_outcome` rows are artifacts,
 * not prose: each is a collapsed card that expands to its `data` exactly
 * as the backend spells it. A reply that stopped for a human carries an
 * approval badge naming the request (R9). Every piece of text — replies,
 * workflow outputs — renders as plain text, never as HTML.
 *
 * Presentation only: `useChatStream` loads the transcript and owns the
 * turn; this component holds just the follow-the-reply scroll.
 */

import { useEffect, useRef } from "react";
import type { MessageOut, MessageRole, TurnOutcome } from "@/lib/types";
import type { ShownTurn, TurnState } from "@/hooks/useChatStream";
import { Spinner } from "@/components/UploadPanel";

interface TranscriptProps {
  /** The open conversation's rows; `null` until its transcript loads. */
  messages: MessageOut[] | null;
  loading: boolean;
  /** The latest turn, as the stream shows it. */
  turn: TurnState;
}

const WIDTH = "max-w-[min(100%,44rem)]";
const BUBBLE = `${WIDTH} rounded border px-3 py-2 [overflow-wrap:anywhere]`;

/** The request a row is waiting on, or waited on: a reply carries it as `pending_request_id`, a plan's outcome rows inside `data`. */
function pendingRequestId(message: MessageOut): string | null {
  if (message.pending_request_id) return message.pending_request_id;
  const value = message.data?.pending_request_id;
  return typeof value === "string" ? value : null;
}

function Json({ value }: { value: unknown }) {
  return (
    <pre className="min-w-0 whitespace-pre-wrap break-all [overflow-wrap:anywhere] font-mono text-xs">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/** One text row of the conversation as a bubble, with what produced it. */
function TextRow({ message }: { message: MessageOut }) {
  const user = message.role === "user";
  const data = message.data;
  const outcome =
    typeof data?.outcome === "string" ? (data.outcome as TurnOutcome) : null;
  const workflow = typeof data?.workflow === "string" ? data.workflow : null;
  const request = pendingRequestId(message);

  return (
    <article
      aria-label={user ? "Your message" : "Assistant reply"}
      className={`flex flex-col gap-1 ${user ? "items-end" : "items-start"}`}
    >
      <Bubble
        role={message.role}
        text={message.content}
        // A reply that is waiting on a human is marked at the bubble too.
        alert={request !== null}
      />
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-700">
        <span>seq {message.seq}</span>
        {outcome ? (
          <span>
            outcome: <span className="font-medium">{outcome}</span>
            {workflow ? <span> · {workflow}</span> : null}
          </span>
        ) : null}
        {request ? (
          <span className="rounded border border-amber-800 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-950 [overflow-wrap:anywhere]">
            approval pending — request {request}
          </span>
        ) : null}
      </p>
    </article>
  );
}

function Bubble({
  role,
  text,
  alert,
}: {
  role: MessageRole;
  text: string;
  /** The text stopped for an approval. */
  alert?: boolean;
}) {
  const user = role === "user";
  return (
    <div
      className={`${BUBBLE} ${
        user
          ? "border-blue-900 bg-blue-50"
          : alert
            ? "border-neutral-400 border-l-4 border-l-amber-800 bg-neutral-50"
            : "border-neutral-400 bg-neutral-50"
      }`}
    >
      <p className="whitespace-pre-wrap break-words">{text}</p>
    </div>
  );
}

/** A `plan` or `workflow_outcome` row: a collapsed card that expands to the artifact. */
function ArtifactRow({ message }: { message: MessageOut }) {
  const request = pendingRequestId(message);
  return (
    <details
      className={`${WIDTH} rounded border bg-neutral-50 text-sm ${
        request
          ? "border-neutral-400 border-l-4 border-l-amber-800"
          : "border-neutral-400"
      }`}
    >
      <summary className="cursor-pointer px-3 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
        <span className="font-medium">
          {message.kind === "plan" ? "Plan" : "Workflow outcome"}
        </span>
        {" — "}
        <span className="[overflow-wrap:anywhere]">{message.content}</span>
      </summary>
      <div className="border-t border-neutral-300 px-3 py-2">
        <div className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-1">
          <span className="font-medium">seq</span>
          <span>{message.seq}</span>
          <span className="font-medium">data</span>
          <Json value={message.data} />
        </div>
      </div>
    </details>
  );
}

/** The latest turn as the stream shows it: the message that started it, and the reply so far. */
function TurnRows({ turn }: { turn: ShownTurn }) {
  const streaming = turn.status === "streaming";
  return (
    <>
      <article aria-label="Your message" className="flex flex-col items-end gap-1">
        <Bubble role="user" text={turn.message} />
      </article>
      <article
        aria-label="Assistant reply"
        className="flex flex-col items-start gap-1"
      >
        <Bubble
          role="assistant"
          text={turn.reply}
          alert={turn.status === "stored" && turn.pendingRequestId !== null}
        />
        {streaming ? (
          <p
            role="status"
            className="flex items-center gap-2 text-xs text-neutral-700"
          >
            <Spinner /> Streaming…
          </p>
        ) : null}
      </article>
    </>
  );
}

export default function Transcript({ messages, loading, turn }: TranscriptProps) {
  const streaming = turn.status === "streaming";
  const reply = turn.status === "idle" ? null : turn.reply;
  // The end of the transcript: it is followed while the reply grows, so
  // the latest piece stays in view — and at no other time.
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (streaming) end.current?.scrollIntoView({ block: "nearest" });
  }, [streaming, reply]);

  return (
    <section aria-labelledby="transcript-title" className="min-w-0">
      <h2 id="transcript-title" className="mb-2 font-semibold">
        Transcript
      </h2>
      <div aria-busy={streaming || loading}>
        {loading && messages === null && turn.status === "idle" ? (
          <p className="flex items-center gap-2 text-neutral-600">
            <Spinner /> Loading transcript…
          </p>
        ) : null}
        {messages?.length === 0 && turn.status === "idle" ? (
          <p className="text-neutral-600">The transcript is empty.</p>
        ) : null}
        <ol className="flex flex-col gap-4">
          {messages?.map((message) => (
            <li key={message.seq}>
              {message.kind === "text" ? (
                <TextRow message={message} />
              ) : (
                <ArtifactRow message={message} />
              )}
            </li>
          ))}
          {turn.status !== "idle" ? (
            <li key="turn">
              <TurnRows turn={turn} />
            </li>
          ) : null}
        </ol>
        <div ref={end} aria-hidden="true" className="h-px" />
      </div>
    </section>
  );
}
