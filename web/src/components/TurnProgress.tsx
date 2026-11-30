"use client";

/**
 * The progress strip (R6, ARCH page table for `/chat`): one line per
 * progress event of the conversation's turns, newest last — where the
 * turn was routed, each plan attempt, every workflow run that starts and
 * finishes, and a run that stopped for an approval. The reply's own
 * events (`reply_delta`) are not listed: the reply itself shows them.
 *
 * Presentation only: `useChatStream` keeps the events (the last 200);
 * this component holds just the follow-the-latest-event scroll.
 */

import { useEffect, useRef } from "react";
import type { ProgressEntry } from "@/hooks/useChatStream";
import { Spinner } from "@/components/UploadPanel";

interface TurnProgressProps {
  /** Oldest first. */
  progress: ProgressEntry[];
  streaming: boolean;
}

/** One progress event as a line. */
function line({ turn, event }: ProgressEntry): string {
  const prefix = `T${turn}`;
  switch (event.event) {
    case "route":
      return `${prefix} route → ${event.outcome}${
        event.workflow ? ` (${event.workflow})` : ""
      }`;
    case "plan":
      return event.valid
        ? `${prefix} plan valid — attempt ${event.attempts} — ${event.steps.length} steps: ${event.steps
            .map((step) => `${step.number}. ${step.workflow}`)
            .join(", ")}`
        : `${prefix} plan invalid — attempt ${event.attempts}${
            event.exhausted ? " — attempts exhausted" : ""
          }`;
    case "workflow_started":
      return `${prefix} started ${event.workflow}${
        event.step === undefined ? "" : ` (step ${event.step})`
      }`;
    case "workflow_finished":
      return `${prefix} finished ${event.workflow}${
        event.step === undefined ? "" : ` (step ${event.step})`
      } — ${event.status}`;
    case "approval_pending":
      return `${prefix} approval pending — ${event.workflow}${
        event.step === undefined ? "" : ` (step ${event.step})`
      } — request ${event.request_id}`;
  }
}

export default function TurnProgress({ progress, streaming }: TurnProgressProps) {
  const count = progress.length;
  // The newest line: followed while a turn runs.
  const latest = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (streaming) latest.current?.scrollIntoView({ block: "nearest" });
  }, [streaming, count]);

  return (
    <section aria-labelledby="progress-title" className="min-w-0">
      <h2 id="progress-title" className="mb-2 font-semibold">
        Progress
      </h2>
      {count === 0 ? (
        <p className="text-neutral-600">
          {streaming ? (
            <>
              <Spinner /> Waiting for the first event…
            </>
          ) : (
            "No progress events yet."
          )}
        </p>
      ) : (
        <ol
          aria-label="Progress events, oldest first"
          className="max-h-64 overflow-y-auto rounded border border-neutral-300 py-1 font-mono text-xs"
        >
          {progress.map((entry, index) => (
            <li
              key={index}
              ref={index === count - 1 ? latest : undefined}
              className="border-t border-neutral-200 px-3 py-0.5 first:border-t-0 [overflow-wrap:anywhere]"
            >
              {line(entry)}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
