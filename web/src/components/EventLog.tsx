"use client";

/**
 * The raw event log (R10, ARCH page table for `/chat`): every event of
 * the conversation's turns exactly as they arrived on the stream — the
 * `event:` name and the `data:` JSON, unformatted and unparsed — so the
 * wire contract can be read straight off the page. It is the debugging
 * view: nothing here is interpreted.
 *
 * Collapsed by default; events keep arriving while it is collapsed, and
 * a later turn adds to it rather than replacing it. Presentation only:
 * `useChatStream` keeps the entries.
 */

import type { LogEntry } from "@/hooks/useChatStream";

interface EventLogProps {
  /** Oldest first. */
  log: LogEntry[];
  streaming: boolean;
}

export default function EventLog({ log, streaming }: EventLogProps) {
  // Turn-opening rows are not events; the count in the summary is events.
  const events = log.filter((entry) => entry.kind === "event").length;

  return (
    <section className="min-w-0">
      <details
        aria-busy={streaming}
        className="rounded border border-neutral-300"
      >
        <summary className="cursor-pointer px-3 py-2 font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-700">
          Raw events ({events})
        </summary>
        <ol aria-label="Raw events, oldest first" className="space-y-2 border-t border-neutral-300 p-3">
          {log.map((entry, index) =>
            entry.kind === "turn" ? (
              <li
                key={index}
                className="pt-2 text-sm font-medium first:pt-0 [overflow-wrap:anywhere]"
              >
                Turn {entry.turn} — {entry.message}
              </li>
            ) : (
              <li key={index} className="min-w-0 font-mono text-xs">
                <p className="font-medium [overflow-wrap:anywhere]">
                  T{entry.turn} {entry.name}
                </p>
                <pre className="whitespace-pre-wrap break-all [overflow-wrap:anywhere] text-neutral-700">
                  {entry.data}
                </pre>
              </li>
            ),
          )}
          {log.length === 0 ? (
            <li className="text-sm text-neutral-600">
              No events yet — they appear as a turn streams.
            </li>
          ) : null}
        </ol>
      </details>
    </section>
  );
}
