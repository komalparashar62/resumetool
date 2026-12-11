"use client";
import React, { useState } from "react";
import { Badge, Button, Dialog, JobStatusBadge, Notice, formatDate } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";
import type { DuplicateCandidate } from "./shared";

export type DuplicateOutcome = { action: "open" | "keep" | "merge"; jobId: string };

/**
 * Likely-duplicate decision (FR-05). Never merges automatically:
 * - Open existing: archives the new copy (restorable via "Show archived") and opens the existing job.
 * - Keep as distinct role: records the decision; both jobs stay active.
 * - Merge: archives the new copy and adds its JD as a new version of the existing job if the text differs.
 */
export function DuplicateDialog({ open, jobId, candidates, onClose, onDone }: { open: boolean; jobId: string; candidates: DuplicateCandidate[]; onClose: () => void; onDone: (o: DuplicateOutcome) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<DuplicateOutcome>) => {
    setBusy(key);
    setError(null);
    try {
      onDone(await fn());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const keepAll = () =>
    run("keep", async () => {
      for (const c of candidates) await api(`/api/jobs/${jobId}/duplicates`, { body: { action: "keep", targetJobId: c.jobId } });
      return { action: "keep", jobId };
    });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="This job may already be saved"
      wide
      footer={
        <>
          <Button onClick={onClose} disabled={!!busy}>
            Decide later
          </Button>
          <Button variant="primary" onClick={keepAll} loading={busy === "keep"} disabled={!!busy && busy !== "keep"}>
            Keep as distinct role
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-700">Nothing is merged automatically. Choose what to do with the job you just saved.</p>
      {error && (
        <div className="mb-3">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
      <ul className="space-y-2">
        {candidates.map((c) => (
          <li key={c.jobId} className="rounded-md border border-slate-200 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-900">{c.title}</span>
              <JobStatusBadge status={c.status} />
              {c.archived && <Badge>Archived</Badge>}
            </div>
            <p className="text-sm text-slate-600">
              {c.companyName ?? "Company unknown"} · {c.locationText ?? "Location not stated"} · saved {formatDate(c.createdAt)}
            </p>
            <p className="mt-1 text-sm text-amber-800">{c.reasonText}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  run(`open-${c.jobId}`, async () => {
                    await api(`/api/jobs/${jobId}`, { method: "PATCH", body: { archived: true } });
                    return { action: "open", jobId: c.jobId };
                  })
                }
                loading={busy === `open-${c.jobId}`}
                disabled={!!busy}
              >
                Open existing
              </Button>
              <Button
                onClick={() =>
                  run(`merge-${c.jobId}`, async () => {
                    const r = await api<{ targetJobId: string }>(`/api/jobs/${jobId}/duplicates`, { body: { action: "merge", targetJobId: c.jobId } });
                    return { action: "merge", jobId: r.targetJobId };
                  })
                }
                loading={busy === `merge-${c.jobId}`}
                disabled={!!busy || c.archived}
              >
                Merge into this job
              </Button>
            </div>
            <p className="mt-1 text-xs text-slate-500">Open existing archives the new copy (restorable). Merge archives it and adds its text as a new JD version of the existing job if different.</p>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
