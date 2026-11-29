"use client";

/**
 * The detail panel: every field of `GET /documents/{id}` for the selected
 * document, and the delete with its confirmation (ARCH page table for
 * `/`). Presentation only — `useDocuments` loads the record and runs the
 * delete; this component holds just the confirm step's own state.
 *
 * Every field of the response is listed, spelled as the backend spells
 * it, so a response can be read straight off the page.
 */

import { useEffect, useRef, useState } from "react";
import type { DocumentDetail as DocumentDetailResponse } from "@/lib/types";
import ErrorBanner from "@/components/ErrorBanner";
import { FlagList, StatusBadge } from "@/components/DocumentTable";
import { Spinner } from "@/components/UploadPanel";

interface DocumentDetailProps {
  /** The loaded record, or `null` when nothing is selected, while loading, or after an error. */
  detail: DocumentDetailResponse | null;
  loading: boolean;
  error: string | null;
  deleting: boolean;
  deleteError: string | null;
  onDelete: (documentId: string) => void;
}

/** One `dt` / `dd` pair; long values (ids, hashes) wrap anywhere. */
function Field({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 border-t border-neutral-200 py-1.5 first:border-t-0 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="font-medium">{name}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

const CANCEL =
  "rounded border border-neutral-500 px-3 py-1 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50";
const DANGER =
  "rounded border border-red-800 px-3 py-1 font-medium text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800 disabled:cursor-not-allowed disabled:opacity-50";

export default function DocumentDetail({
  detail,
  loading,
  error,
  deleting,
  deleteError,
  onDelete,
}: DocumentDetailProps) {
  return (
    <section
      id="document-detail"
      aria-labelledby="document-detail-title"
      aria-busy={loading || deleting}
      className="rounded border border-neutral-300 p-4"
    >
      <h2 id="document-detail-title" className="font-semibold">
        Document detail
      </h2>
      <div className="mt-3 space-y-3 text-sm">
        {loading ? (
          <p className="flex items-center gap-2">
            <Spinner /> Loading…
          </p>
        ) : null}
        {error ? <ErrorBanner text={error} /> : null}
        {deleteError ? <ErrorBanner text={deleteError} /> : null}
        {!loading && !error && !detail ? (
          <p className="text-neutral-600">Choose Details on a row to see a document.</p>
        ) : null}
        {detail ? (
          // Keyed by document: the confirm step never carries over to another document.
          <Record key={detail.document_id} detail={detail} deleting={deleting} onDelete={onDelete} />
        ) : null}
      </div>
    </section>
  );
}

/** The loaded record and its delete button, with the confirm step. */
function Record({
  detail,
  deleting,
  onDelete,
}: {
  detail: DocumentDetailResponse;
  deleting: boolean;
  onDelete: (documentId: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  // The Delete button unmounts while the confirm step is shown, so focus
  // is moved into the step when it opens and back to Delete when it is
  // dismissed — a keyboard user never loses their place.
  const confirmButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const focusDeleteAfter = useRef(false);

  useEffect(() => {
    if (confirming) {
      focusDeleteAfter.current = true;
      confirmButton.current?.focus();
    } else if (focusDeleteAfter.current) {
      focusDeleteAfter.current = false;
      deleteButton.current?.focus();
    }
  }, [confirming]);

  return (
    <>
      <dl>
        <Field name="document_id">{detail.document_id}</Field>
        <Field name="tenant_id">{detail.tenant_id}</Field>
        <Field name="filename">{detail.filename}</Field>
        <Field name="content_hash">{detail.content_hash}</Field>
        <Field name="status">
          <StatusBadge status={detail.status} />
        </Field>
        <Field name="reason">{detail.reason ?? "null"}</Field>
        <Field name="flags">
          <FlagList flags={detail.flags} />
        </Field>
        <Field name="num_chunks">{detail.num_chunks}</Field>
        <Field name="created_at">{detail.created_at}</Field>
        <Field name="updated_at">{detail.updated_at}</Field>
      </dl>
      {confirming ? (
        <div
          role="group"
          aria-label="Confirm delete"
          className="space-y-2 rounded border border-red-800 p-3"
        >
          <p>
            Delete <span className="font-medium [overflow-wrap:anywhere]">{detail.filename}</span>?
            This removes the record and its chunks.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              ref={confirmButton}
              type="button"
              onClick={() => onDelete(detail.document_id)}
              disabled={deleting}
              className="inline-flex items-center gap-2 rounded bg-red-800 px-3 py-1 font-medium text-white hover:bg-red-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deleting ? <Spinner /> : null}
              {deleting ? "Deleting…" : "Confirm delete"}
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={deleting} className={CANCEL}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button ref={deleteButton} type="button" onClick={() => setConfirming(true)} className={DANGER}>
          Delete
        </button>
      )}
    </>
  );
}
