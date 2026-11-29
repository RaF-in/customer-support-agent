"use client";

/**
 * The upload panel (ARCH page table for `/`): a file picker, a timer that
 * runs while the synchronous upload is in flight, and the terminal record
 * the backend answers with — status, reason, flags, chunk count. A failed
 * request (413 / 422 / 502) is shown as an inline error instead.
 *
 * Presentation only: `useDocuments` sends the request and owns the
 * upload's state. This component holds just the file input and the timer.
 * Also exports `Spinner`, the in-flight marker every pending state uses.
 */

import { useEffect, useState } from "react";
import type { UploadState } from "@/hooks/useDocuments";
import { FlagList, StatusBadge } from "@/components/DocumentTable";
import ErrorBanner from "@/components/ErrorBanner";

/** An in-flight marker. Decorative: the text beside it says what is pending. */
export function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-4 shrink-0 animate-spin rounded-full border-2 border-neutral-500 border-t-transparent align-[-0.15em]"
    />
  );
}

interface UploadPanelProps {
  upload: UploadState;
  /** No request may be sent: the tenant is blank. */
  disabled: boolean;
  onUpload: (file: File) => void;
}

const CONTROL =
  "rounded border border-neutral-500 bg-neutral-100 px-3 py-1 hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

/**
 * The elapsed seconds of the upload in flight, to a tenth, from a
 * 100 ms clock; `null` when no upload is in flight.
 */
function useElapsedSeconds(upload: UploadState): string | null {
  // The clock remembers which upload it belongs to, so a second upload
  // never starts from the first one's last reading.
  const [clock, setClock] = useState({ startedAt: 0, now: 0 });
  const startedAt = upload.status === "uploading" ? upload.startedAt : null;

  useEffect(() => {
    if (startedAt === null) return;
    const timer = setInterval(() => setClock({ startedAt, now: Date.now() }), 100);
    return () => clearInterval(timer);
  }, [startedAt]);

  if (startedAt === null) return null;
  const elapsed = clock.startedAt === startedAt ? clock.now - startedAt : 0;
  return Math.max(0, elapsed / 1000).toFixed(1);
}

export default function UploadPanel({ upload, disabled, onUpload }: UploadPanelProps) {
  const uploading = upload.status === "uploading";
  const elapsed = useElapsedSeconds(upload);

  return (
    <section aria-labelledby="upload-title" className="rounded border border-neutral-300 p-4">
      <h2 id="upload-title" className="font-semibold">
        Upload
      </h2>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          const file = new FormData(event.currentTarget).get("file");
          if (file instanceof File) onUpload(file);
        }}
      >
        <div className="min-w-0 max-w-full">
          <label htmlFor="file" className="block text-sm">
            Document (.pdf, .txt, .docx)
          </label>
          <input
            id="file"
            name="file"
            type="file"
            disabled={uploading}
            className="mt-1 block max-w-full text-sm file:rounded file:border-0 file:bg-neutral-100 file:px-3 file:py-1 file:hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-50"
          />
        </div>
        <button type="submit" disabled={disabled || uploading} className={CONTROL}>
          Upload
        </button>
      </form>
      <div className="mt-3 space-y-3 text-sm">
        {uploading ? (
          // The live region says what is happening; the tenths tick
          // ten times a second and stay out of it.
          <p role="status" className="flex flex-wrap items-center gap-2">
            <Spinner />
            <span>
              Uploading <span className="[overflow-wrap:anywhere]">{upload.filename}</span>…
            </span>
            <span className="tabular-nums" aria-hidden="true">
              {elapsed} s
            </span>
          </p>
        ) : null}
        {upload.status === "failed" ? <ErrorBanner text={upload.error} /> : null}
        {upload.status === "done" ? (
          <div role="status" className="rounded border border-neutral-300 p-3">
            <h3 className="font-medium [overflow-wrap:anywhere]">Result for {upload.filename}</h3>
            <dl className="mt-2 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
              <dt className="font-medium">document_id</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">{upload.result.document_id}</dd>
              <dt className="font-medium">status</dt>
              <dd>
                <StatusBadge status={upload.result.status} />
              </dd>
              <dt className="font-medium">reason</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">{upload.result.reason ?? "null"}</dd>
              <dt className="font-medium">flags</dt>
              <dd className="min-w-0">
                <FlagList flags={upload.result.flags} />
              </dd>
              <dt className="font-medium">num_chunks</dt>
              <dd>{upload.result.num_chunks}</dd>
            </dl>
          </div>
        ) : null}
      </div>
    </section>
  );
}
