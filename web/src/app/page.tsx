"use client";

/**
 * The ingestion page (ARCH page table for `/`): upload, the document
 * table with detail and delete, and the search box under the table.
 *
 * The page body is keyed by the tenant: changing the tenant in the top
 * bar remounts it, so the list reloads and the detail, the hits and any
 * upload state start over for the new tenant (ARCH page behaviour). A
 * blank tenant sends nothing — upload, delete and search are disabled
 * (developer decision 5).
 */

import DocumentDetail from "@/components/DocumentDetail";
import DocumentTable from "@/components/DocumentTable";
import ErrorBanner from "@/components/ErrorBanner";
import SearchPanel from "@/components/SearchPanel";
import UploadPanel, { Spinner } from "@/components/UploadPanel";
import { useDocuments } from "@/hooks/useDocuments";
import { useTenant } from "@/hooks/useTenant";

export default function Home() {
  const { tenant } = useTenant();
  return <Ingestion key={tenant} tenantId={tenant} />;
}

function Ingestion({ tenantId }: { tenantId: string }) {
  const documents = useDocuments(tenantId);
  const blank = tenantId === "";

  return (
    <div>
      <h1 className="text-2xl font-semibold">Ingestion</h1>
      {blank ? (
        <p role="status" className="mt-2 text-neutral-700">
          Set a tenant in the top bar to list, upload, delete or search documents.
        </p>
      ) : null}
      {/* From 1024 px: the table with the search box under it on the left,
          the detail panel on the right. Below that, one column in DOM
          order. */}
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 lg:col-span-2">
          <UploadPanel
            upload={documents.upload}
            disabled={blank}
            onUpload={(file) => void documents.uploadFile(file)}
          />
        </div>
        <section aria-labelledby="documents-title" className="min-w-0">
          <h2 id="documents-title" className="mb-2 font-semibold">
            Documents
          </h2>
          {documents.listError ? <ErrorBanner text={documents.listError} /> : null}
          {blank ? (
            <p className="text-neutral-600">No tenant set.</p>
          ) : documents.documents === null ? (
            documents.listError ? null : (
              <p className="flex items-center gap-2 text-neutral-600">
                <Spinner /> Loading documents…
              </p>
            )
          ) : documents.documents.length === 0 ? (
            <p className="text-neutral-600">No documents for this tenant.</p>
          ) : (
            <DocumentTable
              documents={documents.documents}
              selectedId={documents.detail?.document_id ?? null}
              chunkCountOf={(documentId) =>
                documents.detail?.document_id === documentId
                  ? documents.detail.num_chunks
                  : null
              }
              loading={documents.listLoading}
              onOpen={(documentId) => void documents.openDocument(documentId)}
            />
          )}
        </section>
        <div className="min-w-0 lg:col-start-2 lg:row-start-2 lg:row-span-2 lg:self-start">
          <DocumentDetail
            detail={documents.detail}
            loading={documents.detailLoading}
            error={documents.detailError}
            deleting={documents.deleting}
            deleteError={documents.deleteError}
            onDelete={(documentId) => void documents.removeDocument(documentId)}
          />
        </div>
        <div className="min-w-0">
          <SearchPanel
            hits={documents.hits}
            searching={documents.searching}
            error={documents.searchError}
            disabled={blank}
            onSearch={(query, topK) => void documents.runSearch(query, topK)}
          />
        </div>
      </div>
    </div>
  );
}
