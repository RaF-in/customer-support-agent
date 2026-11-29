"use client";

/**
 * The tenant's documents as a table: filename, status, flags, reason,
 * chunk count and the action that opens a row's detail (ARCH page table
 * for `/`). Presentation only — the rows, the selection and the callback
 * come from `useDocuments` through the page.
 *
 * Also exports the two pieces every document view shares: `StatusBadge`
 * (status is conveyed by its text, never by colour alone) and `FlagList`
 * (the backend's `flags` object, rendered as text).
 *
 * Under 640 px the table stacks: each row becomes a block and every cell
 * shows its own label, so nothing scrolls sideways on a phone.
 */

import type { DocumentStatus, DocumentSummary } from "@/lib/types";

const STATUS_STYLES: Record<DocumentStatus, string> = {
  ready: "border-green-800 bg-green-50 text-green-950",
  failed: "border-red-800 bg-red-50 text-red-950",
  processing: "border-amber-800 bg-amber-50 text-amber-950",
  pending: "border-neutral-500 bg-neutral-100 text-neutral-950",
};

/** A document's status as a labelled badge — the word is the status. */
export function StatusBadge({ status }: { status: DocumentStatus }) {
  return (
    <span
      className={`inline-block rounded border px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

/** One flag value as text: `key` for a true boolean, otherwise `key: value`. */
function flagText(key: string, value: unknown): string {
  if (value === true) return key;
  if (value === null || value === undefined) return `${key}: null`;
  if (typeof value === "object") return `${key}: ${JSON.stringify(value)}`;
  return `${key}: ${String(value)}`;
}

/**
 * A document's `flags` as plain text, one flag per item, exactly as the
 * backend spells the keys. An empty object renders as "none".
 */
export function FlagList({ flags }: { flags: Record<string, unknown> }) {
  const entries = Object.entries(flags);
  if (entries.length === 0) return <span className="text-neutral-500">none</span>;
  return (
    <ul className="list-disc pl-4">
      {entries.map(([key, value]) => (
        <li key={key} className="break-all [overflow-wrap:anywhere]">
          {flagText(key, value)}
        </li>
      ))}
    </ul>
  );
}

interface DocumentTableProps {
  documents: DocumentSummary[];
  /** The id of the row whose detail is open, if any. */
  selectedId: string | null;
  /**
   * The chunk count shown in a row. The list endpoint does not carry
   * `num_chunks`, so the page supplies it for a row whose detail is
   * loaded and `null` for the others (the cell then shows "—").
   */
  chunkCountOf: (documentId: string) => number | null;
  /** A list request is in flight. */
  loading: boolean;
  onOpen: (documentId: string) => void;
}

// The per-cell label, shown only in the stacked (under 640 px) layout.
function CellLabel({ children }: { children: string }) {
  return <span className="font-medium sm:hidden">{children}: </span>;
}

const CELL = "block px-3 py-1 sm:table-cell sm:py-2";

export default function DocumentTable({
  documents,
  selectedId,
  chunkCountOf,
  loading,
  onOpen,
}: DocumentTableProps) {
  return (
    <div className="overflow-hidden rounded border border-neutral-300" aria-busy={loading}>
      <table className="block w-full text-sm sm:table sm:border-collapse" aria-label="Documents, newest first">
        <thead className="hidden bg-neutral-100 text-left sm:table-header-group">
          <tr>
            <th scope="col" className="px-3 py-2">
              Document
            </th>
            <th scope="col" className="px-3 py-2">
              Status
            </th>
            <th scope="col" className="px-3 py-2">
              Reason
            </th>
            <th scope="col" className="px-3 py-2">
              Chunks
            </th>
            <th scope="col" className="px-3 py-2">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="block sm:table-row-group">
          {documents.map((document) => {
            const selected = document.document_id === selectedId;
            const chunks = chunkCountOf(document.document_id);
            return (
              <tr key={document.document_id} className="block border-t border-neutral-300 first:border-t-0 sm:table-row">
                <td className={`${CELL} pt-2`}>
                  <CellLabel>Document</CellLabel>
                  <span className="break-all [overflow-wrap:anywhere]">{document.filename}</span>
                  <div className="mt-1 text-neutral-700">
                    <span className="font-medium sm:hidden">Flags: </span>
                    <FlagList flags={document.flags} />
                  </div>
                </td>
                <td className={CELL}>
                  <CellLabel>Status</CellLabel>
                  <StatusBadge status={document.status} />
                </td>
                <td className={`${CELL} [overflow-wrap:anywhere]`}>
                  <CellLabel>Reason</CellLabel>
                  {document.reason ?? <span className="text-neutral-500">—</span>}
                </td>
                <td className={CELL}>
                  <CellLabel>Chunks</CellLabel>
                  {chunks ?? <span className="text-neutral-500">—</span>}
                </td>
                <td className={`${CELL} py-2`}>
                  <button
                    type="button"
                    onClick={() => onOpen(document.document_id)}
                    aria-expanded={selected}
                    aria-controls="document-detail"
                    className="rounded border border-neutral-500 px-2 py-1 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                  >
                    Details
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
