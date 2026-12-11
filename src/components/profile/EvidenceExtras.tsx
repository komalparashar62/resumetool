"use client";
import React, { useRef, useState } from "react";
import { Button, ErrorState, LoadingState, Notice, formatDate, toast } from "@/components/ui";
import { api, errorMessage, useApi } from "@/lib/client/api";

/** Evidence detail: approval blockers, supporting attachment (vault document) and immutable revision history. */
export function EvidenceExtras({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data, error, isLoading, mutate } = useApi<{ item: any; revisions: any[]; attachment: any; approvalBlockers: string[] }>(`/api/evidence/${id}`);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  if (isLoading) return <LoadingState label="Loading evidence details…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const upload = async (file: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      await api(`/api/evidence/${id}/attachment`, { form });
      toast("Attachment uploaded to your vault");
      mutate();
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const detach = async () => {
    setBusy(true);
    try {
      await api(`/api/evidence/${id}/attachment`, { method: "DELETE" });
      toast("Attachment unlinked (the file remains in your document vault)");
      mutate();
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 pt-3">
      {data.approvalBlockers.length > 0 && data.item.status !== "approved" && (
        <Notice tone="amber" title="Cannot be approved yet">
          <ul className="list-disc pl-5">
            {data.approvalBlockers.map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </Notice>
      )}
      <div>
        <h3 className="text-sm font-semibold text-slate-800">Supporting attachment</h3>
        {data.attachment ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <a className="text-indigo-700 underline" href={`/api/evidence/${id}/attachment`}>
              {data.attachment.filename}
            </a>
            <span className="text-xs text-slate-500">uploaded {formatDate(data.attachment.createdAt)}</span>
            <Button variant="ghost" onClick={detach} loading={busy}>
              Unlink
            </Button>
          </div>
        ) : (
          <p className="mt-1 text-sm text-slate-600">No attachment. Upload a document that supports this claim (PDF, DOCX, TXT, MD, PNG, JPG; max 10 MB). It is stored privately in your vault.</p>
        )}
        <label className="mt-2 inline-flex items-center gap-2 text-sm">
          <span className="sr-only">Upload supporting document</span>
          <input ref={fileRef} type="file" accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg" disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} className="text-sm" aria-label="Upload supporting document" />
        </label>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-slate-800">Revision history</h3>
        <ol className="mt-1 flex flex-col gap-1 text-xs text-slate-700">
          {data.revisions.map((r) => (
            <li key={r.id}>
              <span className="font-medium">Revision {r.revision}</span> · {formatDate(r.createdAt, true)} — “{String(r.snapshot?.claim ?? "")}”{r.snapshot?.metricValue ? ` (${r.snapshot.metricValue}${r.snapshot.metricUnit ? " " + r.snapshot.metricUnit : ""})` : ""}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
