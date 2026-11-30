"use client";

/**
 * The chat page (ARCH page table for `/chat`): send a message and read
 * the reply as it streams — the reply grows in its bubble, the progress
 * strip shows routing, plan and workflow events as they happen, and the
 * raw event log shows every event for debugging. The open conversation
 * is the `c` query parameter of the URL, so reopening the page — after a
 * disconnect, or after leaving mid-turn — shows what the server persisted.
 *
 * The approvals panel sits on the right (R9): deciding a request is one
 * non-streaming request (A13), after which the transcript is reloaded —
 * the decision's outcome lands in the open conversation.
 *
 * The page body is keyed by the tenant and the user id: changing either
 * in the top bar remounts it, which clears the conversation and removes
 * `?c=` from the URL (ARCH page behaviour). A blank tenant sends nothing
 * (developer decision 5).
 */

import { useCallback, useState } from "react";
import { useApprovals } from "@/hooks/useApprovals";
import { useChatStream } from "@/hooks/useChatStream";
import { useTenant } from "@/hooks/useTenant";
import { useUserId } from "@/components/TopBar";
import ApprovalsPanel from "@/components/ApprovalsPanel";
import ErrorBanner from "@/components/ErrorBanner";
import EventLog from "@/components/EventLog";
import Transcript from "@/components/Transcript";
import TurnProgress from "@/components/TurnProgress";
import { Spinner } from "@/components/UploadPanel";

const CONTROL =
  "rounded border border-neutral-500 bg-neutral-100 px-3 py-1 hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

export default function ChatPage() {
  const { tenant } = useTenant();
  const { userId } = useUserId();

  return <Conversation key={`${tenant}\n${userId}`} tenantId={tenant} userId={userId} />;
}

function Conversation({ tenantId, userId }: { tenantId: string; userId: string }) {
  const chat = useChatStream(tenantId, userId);
  const [draft, setDraft] = useState("");
  const streaming = chat.turn.status === "streaming";
  const blank = tenantId === "";
  // A turn that stops for an approval puts a request in the queue: the
  // panel reads the queue again when that happens.
  const approvals = useApprovals(tenantId, chat.approvalTurns);
  // A decision ends the pause a reply is waiting on: read the transcript again.
  const { conversationId, reloadTranscript } = chat;
  const afterDecision = useCallback(() => {
    if (conversationId !== null) reloadTranscript();
  }, [conversationId, reloadTranscript]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Chat</h1>
        <button
          type="button"
          onClick={chat.newConversation}
          disabled={chat.conversationId === null || streaming}
          className={CONTROL}
        >
          New conversation
        </button>
      </div>
      {blank ? (
        <p role="status" className="mt-2 text-neutral-700">
          Set a tenant in the top bar to send a message.
        </p>
      ) : null}
      <form
        aria-label="Send a message"
        className="mt-4 rounded border border-neutral-300 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          setDraft("");
          void chat.send(draft);
        }}
      >
        <label htmlFor="message" className="block text-sm">
          Message
        </label>
        <textarea
          id="message"
          rows={2}
          value={draft}
          // One turn at a time: nothing can be typed or sent while one streams.
          disabled={streaming}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends; Shift+Enter is a line break.
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          className="mt-1 block w-full rounded border border-neutral-400 px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="submit" disabled={blank || streaming} className={CONTROL}>
            Send
          </button>
          {streaming ? (
            <p role="status" className="flex items-center gap-2 text-sm text-neutral-700">
              <Spinner /> Streaming…
            </p>
          ) : null}
        </div>
      </form>

      <div className="mt-4 space-y-3" aria-live="polite">
        {chat.transcriptError ? <ErrorBanner text={chat.transcriptError} /> : null}
        {chat.turn.status === "failed" ? <ErrorBanner text={chat.turn.error} /> : null}
        {chat.turn.status === "failed" && chat.turn.lost ? (
          <button
            type="button"
            onClick={chat.reloadTranscript}
            disabled={chat.transcriptLoading}
            className={CONTROL}
          >
            Reload transcript
          </button>
        ) : null}
      </div>

      {/* From 1024 px: the conversation on the left, the approvals panel
          on the right. Below that, one column in DOM order. */}
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-6">
          {chat.conversationId === null &&
          chat.transcript === null &&
          chat.turn.status === "idle" ? (
            <p className="text-neutral-600">No conversation yet — send a message to start one.</p>
          ) : null}
          <Transcript
            messages={chat.transcript?.messages ?? null}
            loading={chat.transcriptLoading}
            turn={chat.turn}
          />
          <TurnProgress progress={chat.progress} streaming={streaming} />
          <EventLog log={chat.log} streaming={streaming} />
        </div>
        <div className="min-w-0 lg:self-start">
          <ApprovalsPanel approvals={approvals} onDecided={afterDecision} />
        </div>
      </div>
    </div>
  );
}
