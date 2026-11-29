"use client";

/**
 * The ingestion page's state (ARCH Module Boundaries: hooks call
 * `lib/client/api.ts`; components never do). One hook holds the five
 * things the page does — list, upload, detail, delete, search — each with
 * its own data, pending and error state.
 *
 * The hook is scoped to one tenant: the page remounts it with `key` when
 * the tenant changes, so every piece of state starts over and a response
 * that arrives late for the previous tenant lands on an unmounted hook.
 * Within one tenant, only the latest list / detail / search request may
 * write its result — an older one that finishes later is dropped.
 *
 * Nothing retries and nothing is cached: the list loads on mount and
 * after an upload or a delete (ARCH "Performance").
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteDocument,
  errorText,
  getDocument,
  listDocuments,
  search,
  uploadDocument,
} from "@/lib/client/api";
import type {
  DocumentDetail,
  DocumentSummary,
  SearchHit,
  UploadResponse,
} from "@/lib/types";

export type UploadState =
  | { status: "idle" }
  /** `startedAt` is when the request was sent; the page shows a timer from it. */
  | { status: "uploading"; filename: string; startedAt: number }
  | { status: "done"; filename: string; result: UploadResponse }
  | { status: "failed"; error: string };

export interface DocumentsState {
  /** The tenant every call below goes to. */
  tenantId: string;

  // --- List (`GET /documents`) ----------------------------------------------
  /** `null` until the first successful load. */
  documents: DocumentSummary[] | null;
  /** A list request is in flight (the first load or a reload). */
  listLoading: boolean;
  listError: string | null;
  reload: () => void;

  // --- Upload (`POST /documents`) --------------------------------------------
  upload: UploadState;
  uploadFile: (file: File) => Promise<void>;

  // --- Detail (`GET /documents/{id}`) -----------------------------------------
  /** `null` while nothing is selected, while loading, or after an error. */
  detail: DocumentDetail | null;
  detailLoading: boolean;
  detailError: string | null;
  openDocument: (documentId: string) => Promise<void>;
  closeDetail: () => void;

  // --- Delete (`DELETE /documents/{id}`) --------------------------------------
  deleting: boolean;
  deleteError: string | null;
  removeDocument: (documentId: string) => Promise<void>;

  // --- Search (`POST /search`) ------------------------------------------------
  /** `null` until a search succeeds; `[]` is a search with no hits. */
  hits: SearchHit[] | null;
  searching: boolean;
  searchError: string | null;
  runSearch: (query: string, topK: number) => Promise<void>;
}

export function useDocuments(tenantId: string): DocumentsState {
  const [documents, setDocuments] = useState<DocumentSummary[] | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [upload, setUpload] = useState<UploadState>({ status: "idle" });
  const [detail, setDetail] = useState<DocumentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Latest-request markers: a detail or search request writes its result
  // only while it is still the latest of its kind.
  const latestDetail = useRef(0);
  const latestSearch = useRef(0);
  // Uploads are single-flight (one at a time per tenant).
  const uploadInFlight = useRef(false);

  // Bumped to load the list: on mount (revision 0) and after an upload
  // or a delete.
  const [listRevision, setListRevision] = useState(0);

  useEffect(() => {
    if (tenantId === "") return;
    // A later revision, another tenant or an unmount retires this
    // request, so only a current one may write its result.
    let retired = false;
    listDocuments(tenantId).then(
      (rows) => {
        if (retired) return;
        setDocuments(rows);
        setListError(null);
        setListLoading(false);
      },
      (error: unknown) => {
        if (retired) return;
        // Rows already shown stay; the banner says the reload failed.
        setListError(errorText(error));
        setListLoading(false);
      },
    );
    return () => {
      retired = true;
    };
  }, [tenantId, listRevision]);

  const reload = useCallback(() => {
    setListLoading(true);
    setListRevision((revision) => revision + 1);
  }, []);

  const uploadFile = useCallback(
    async (file: File) => {
      if (tenantId === "" || uploadInFlight.current) return;
      uploadInFlight.current = true;
      setUpload({ status: "uploading", filename: file.name, startedAt: Date.now() });
      let result: UploadResponse;
      try {
        result = await uploadDocument(tenantId, file);
      } catch (error) {
        // 413 / 422 / 502: no record was created, so the list is not reloaded.
        setUpload({ status: "failed", error: errorText(error) });
        uploadInFlight.current = false;
        return;
      }
      uploadInFlight.current = false;
      // The request answered with a terminal record (ready or failed):
      // show it, then reload the list so the new row is there.
      setUpload({ status: "done", filename: file.name, result });
      reload();
    },
    [tenantId, reload],
  );

  const closeDetail = useCallback(() => {
    // Any detail request still in flight is superseded.
    latestDetail.current += 1;
    setDetail(null);
    setDetailLoading(false);
    setDetailError(null);
    setDeleteError(null);
  }, []);

  const openDocument = useCallback(
    async (documentId: string) => {
      const request = ++latestDetail.current;
      // What is shown always belongs to the latest request.
      setDetail(null);
      setDetailError(null);
      setDeleteError(null);
      setDetailLoading(true);
      try {
        const result = await getDocument(tenantId, documentId);
        if (request !== latestDetail.current) return;
        setDetail(result);
      } catch (error) {
        if (request !== latestDetail.current) return;
        setDetailError(errorText(error));
      } finally {
        if (request === latestDetail.current) setDetailLoading(false);
      }
    },
    [tenantId],
  );

  const removeDocument = useCallback(
    async (documentId: string) => {
      setDeleting(true);
      setDeleteError(null);
      try {
        await deleteDocument(tenantId, documentId);
      } catch (error) {
        setDeleteError(errorText(error));
        setDeleting(false);
        return;
      }
      setDeleting(false);
      // Close the detail only if it still shows the deleted document
      // (another row may have been opened while the delete ran).
      latestDetail.current += 1;
      setDetail((current) => (current?.document_id === documentId ? null : current));
      setDetailLoading(false);
      setDetailError(null);
      reload();
    },
    [tenantId, reload],
  );

  const runSearch = useCallback(
    async (query: string, topK: number) => {
      const request = ++latestSearch.current;
      setSearching(true);
      setSearchError(null);
      try {
        const result = await search(tenantId, query, topK);
        if (request !== latestSearch.current) return;
        setHits(result);
      } catch (error) {
        if (request !== latestSearch.current) return;
        // Hits of an earlier query would read as this query's: they go.
        setHits(null);
        setSearchError(errorText(error));
      } finally {
        if (request === latestSearch.current) setSearching(false);
      }
    },
    [tenantId],
  );

  return {
    tenantId,
    documents,
    listLoading,
    listError,
    reload,
    upload,
    uploadFile,
    detail,
    detailLoading,
    detailError,
    openDocument,
    closeDetail,
    deleting,
    deleteError,
    removeDocument,
    hits,
    searching,
    searchError,
    runSearch,
  };
}
