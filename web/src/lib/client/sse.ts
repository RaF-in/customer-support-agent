/**
 * A hand-written Server-Sent Events reader over a `fetch` response body
 * (ARCH decision A11 — no AI SDK, no library). It knows the wire format
 * only: `event:` / `data:` lines and blank-line dispatch. It knows nothing
 * about turns, so what a closed stream means is left to the caller: the
 * stream ending is reported once, as the last item.
 */

/** One parsed message: the `event:` name and the `data:` payload (multi-line data joined with `\n`). */
export interface SseEvent {
  kind: "event";
  event: string;
  data: string;
}

/** How the stream ended. `closed` — the server ended it, normally or cut
 * off; `failed` — the connection or the reader raised. */
export type SseEnd =
  | { kind: "end"; reason: "closed" }
  | { kind: "end"; reason: "failed"; error: unknown };

export type SseItem = SseEvent | SseEnd;

const decoder = new TextDecoder();

/** Read a `text/event-stream` body to its end. Items are the events, then
 * exactly one `SseEnd`. Leaving the loop early cancels the body. */
export async function* readSse(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SseItem, void, void> {
  const reader = body.getReader();
  const line = createLineParser();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // Only whole lines are consumed. A trailing `\r` stays buffered: it
      // may be the first half of a `\r\n` that the next chunk completes.
      const end = buffer.endsWith("\r") ? buffer.length - 1 : buffer.length;
      const lines = buffer.slice(0, end).split(/\r\n|\r|\n/);
      buffer = buffer.slice(end);
      // The text after the last newline is an unfinished line: kept.
      buffer = (lines.pop() ?? "") + buffer;
      for (const text of lines) {
        const item = line(text);
        if (item) yield item;
      }
    }
    // An event not terminated by a blank line is incomplete: dropped.
    yield { kind: "end", reason: "closed" };
  } catch (error) {
    yield { kind: "end", reason: "failed", error };
  } finally {
    reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** Per-stream parser state: feeds one line, returns the message when the
 * blank line that terminates it has just been seen. */
function createLineParser() {
  let event = "";
  let data: string[] = [];
  return (text: string): SseEvent | null => {
    if (text === "") {
      const item: SseEvent | null = data.length
        ? { kind: "event", event, data: data.join("\n") }
        : null;
      event = "";
      data = [];
      return item;
    }
    if (text.startsWith(":")) return null; // a comment
    const colon = text.indexOf(":");
    const field = colon === -1 ? text : text.slice(0, colon);
    let value = colon === -1 ? "" : text.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event += value;
    else if (field === "data") data.push(value);
    // `id` and `retry` carry nothing this client uses.
    return null;
  };
}
