"use client";
import { useState } from "react";
import { api, ApiError } from "@/lib/client/api";
import { Badge, Button, ErrorState, Notice, Table, formatDate, toast } from "@/components/ui";
import { WarningsList } from "./shared";

interface ExportRow {
  id: string;
  format: string;
  filename: string;
  size: number;
  validated: boolean;
  localeRuleVersion: number | null;
  createdAt: string;
}

function triggerDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Draft exports are always allowed and labelled; validated exports are blocked by critical failures/unsupported claims. */
export function ExportPanel({ versionId, exports, onDone, onSelectEntry }: { versionId: string; exports: ExportRow[]; onDone: () => void; onSelectEntry: (id: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ criticalFailures: { format: string; key: string; detail: string }[]; blockingClaims: { code: string; message: string; entryId?: string }[] } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const doExport = async (format: "pdf" | "docx" | "txt", mode: "draft" | "validated") => {
    setBusy(`${format}-${mode}`);
    setErr(null);
    setBlocked(null);
    try {
      const r = await api<{ downloadUrl: string }>(`/api/resumes/${versionId}/export`, { body: { format, mode } });
      triggerDownload(r.downloadUrl);
      toast(`${mode === "draft" ? "Draft" : "Validated"} ${format.toUpperCase()} exported`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "validation_failed") setBlocked(e.details as typeof blocked);
      else setErr(e);
    } finally {
      setBusy(null);
      onDone();
    }
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="rounded-md border border-slate-200 p-3">
          <h3 className="text-sm font-medium">Validated export</h3>
          <p className="mb-2 text-xs text-slate-600">Runs every ATS check first; blocked on critical failures or unsupported claims.</p>
          <div className="flex flex-wrap gap-2">
            {(["pdf", "docx", "txt"] as const).map((f) => (
              <Button key={f} variant="primary" onClick={() => doExport(f, "validated")} loading={busy === `${f}-validated`} disabled={!!busy}>
                {f.toUpperCase()}
              </Button>
            ))}
          </div>
        </div>
        <div className="rounded-md border border-slate-200 p-3">
          <h3 className="text-sm font-medium">Draft export</h3>
          <p className="mb-2 text-xs text-slate-600">Always available; the filename is marked DRAFT and the file is not validated.</p>
          <div className="flex flex-wrap gap-2">
            {(["pdf", "docx", "txt"] as const).map((f) => (
              <Button key={f} onClick={() => doExport(f, "draft")} loading={busy === `${f}-draft`} disabled={!!busy}>
                {f.toUpperCase()} (draft)
              </Button>
            ))}
          </div>
        </div>
      </div>
      {err != null && <ErrorState error={err} />}
      {blocked && (
        <Notice tone="red" title="Validated export blocked">
          {blocked.criticalFailures.length > 0 && (
            <ul className="list-disc pl-5">
              {blocked.criticalFailures.map((c, i) => (
                <li key={i}>
                  {c.format.toUpperCase()} — {c.key.replace(/_/g, " ")}: {c.detail}
                </li>
              ))}
            </ul>
          )}
          {blocked.blockingClaims.length > 0 && (
            <div className="mt-1">
              <WarningsList warnings={blocked.blockingClaims} onSelectEntry={onSelectEntry} />
            </div>
          )}
          <p className="mt-1">You can still download a draft export.</p>
        </Notice>
      )}
      <Table
        columns={[
          { key: "file", label: "File" },
          { key: "kind", label: "Type" },
          { key: "rule", label: "Locale rule" },
          { key: "created", label: "Created" },
          { key: "dl", label: "Download" },
        ]}
        rows={exports.map((e) => ({
          __key: e.id,
          file: (
            <span className="break-all">
              {e.filename} <span className="text-xs text-slate-500">({Math.max(1, Math.round(e.size / 1024))} KB)</span>
            </span>
          ),
          kind: e.validated ? <Badge tone="green">Validated</Badge> : <Badge tone="amber">Draft</Badge>,
          rule: e.localeRuleVersion != null ? `v${e.localeRuleVersion}` : "—",
          created: formatDate(e.createdAt, true),
          dl: (
            <a className="text-indigo-700 underline" href={`/api/exports/${e.id}/download`}>
              Download {e.format.toUpperCase()}
            </a>
          ),
        }))}
        empty={<p className="text-sm text-slate-600">No exports for this version yet.</p>}
      />
    </div>
  );
}
