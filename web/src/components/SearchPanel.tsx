"use client";

/**
 * The search box under the document table (R8, ARCH page table for `/`):
 * a query, `top_k`, and the hits — score, document, passage, metadata —
 * exactly as `POST /search` returns them. Presentation only: the query
 * and `top_k` typed here are sent as typed by `useDocuments`, and the
 * backend's answer — hits or a validation error — is what is shown.
 */

import { useState } from "react";
import type { SearchHit } from "@/lib/types";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/UploadPanel";

interface SearchPanelProps {
  /** `null` until a search succeeds. */
  hits: SearchHit[] | null;
  searching: boolean;
  error: string | null;
  /** No request may be sent: the tenant is blank. */
  disabled: boolean;
  onSearch: (query: string, topK: number) => void;
}

const CONTROL =
  "rounded border border-neutral-500 px-3 py-1 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50";

export default function SearchPanel({ hits, searching, error, disabled, onSearch }: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const [topK, setTopK] = useState("10");

  return (
    <section aria-labelledby="search-title" className="rounded border border-neutral-300 p-4">
      <h2 id="search-title" className="font-semibold">
        Search
      </h2>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          onSearch(query, Number(topK));
        }}
      >
        <div className="min-w-0 flex-1 basis-48">
          <label htmlFor="query" className="block text-sm">
            Query
          </label>
          <input
            id="query"
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
            className="mt-1 w-full rounded border border-neutral-400 px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          />
        </div>
        <div>
          <label htmlFor="top_k" className="block text-sm">
            top_k
          </label>
          <input
            id="top_k"
            type="number"
            min={1}
            max={100}
            step={1}
            value={topK}
            onChange={(event) => setTopK(event.target.value)}
            className="mt-1 w-20 rounded border border-neutral-400 px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          />
        </div>
        <button type="submit" disabled={disabled || searching} className={CONTROL}>
          Search
        </button>
      </form>
      <div className="mt-3 space-y-3 text-sm" aria-busy={searching}>
        {searching ? (
          <p className="flex items-center gap-2">
            <Spinner /> Searching…
          </p>
        ) : null}
        {error ? <ErrorBanner text={error} /> : null}
        {hits !== null && hits.length === 0 ? (
          <p className="text-neutral-600">No hits.</p>
        ) : null}
        {hits && hits.length > 0 ? (
          <ol className="space-y-3" aria-label="Search hits">
            {hits.map((hit, index) => (
              <li key={index} className="rounded border border-neutral-200 p-3">
                <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3">
                  <span className="font-medium">score</span>
                  <span>{hit.score}</span>
                  <span className="font-medium">document</span>
                  <span className="break-all">{hit.document_id}</span>
                  <span className="font-medium">passage</span>
                  <span className="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                    {hit.content}
                  </span>
                  <span className="font-medium">metadata</span>
                  <pre className="min-w-0 whitespace-pre-wrap break-all [overflow-wrap:anywhere] font-mono text-xs">
                    {JSON.stringify(hit.metadata, null, 2)}
                  </pre>
                </div>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </section>
  );
}
