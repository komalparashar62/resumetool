"use client";
import { useEffect, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Button, Checkbox, Dialog, ErrorState, Field, Input, LoadingState, Notice, Select, Textarea, formatDate, toast } from "@/components/ui";
import { CHANNELS } from "@/lib/services/tracker/constants";
import { browserTimeZone, TimeZoneSelect } from "./common";

interface ExportOption {
  id: string;
  format: string;
  filename: string;
  createdAt: string;
  resumeVersionName: string;
  resumeVersionNo: number;
  resumeVersionStatus: string;
  forThisJob: boolean;
}

function nowLocal() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Explicit "Mark applied" confirmation: channel, applied date/time + zone or "date unknown",
 * and the exact resume export that was submitted (or none/unknown). CareerOS never submits applications.
 */
export function MarkAppliedDialog({ open, onClose, jobId, applicationId, onDone }: { open: boolean; onClose: () => void; jobId: string; applicationId?: string | null; onDone: () => void }) {
  const ws = useApi<{ applications: { id: string; isPrimary: boolean; attemptNo: number; channel: string | null; appliedAt: string | null; appliedDateUnknown: boolean }[]; exports: ExportOption[] }>(open ? `/api/jobs/${jobId}/application` : null);
  const [channel, setChannel] = useState("");
  const [source, setSource] = useState("");
  const [dateUnknown, setDateUnknown] = useState(false);
  const [local, setLocal] = useState(nowLocal());
  const [tz, setTz] = useState("UTC");
  const [outside, setOutside] = useState(false);
  const [exportId, setExportId] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTz(browserTimeZone());
      setLocal(nowLocal());
      setConfirmed(false);
      setError(null);
    }
  }, [open]);

  const app = ws.data?.applications.find((a) => (applicationId ? a.id === applicationId : a.isPrimary));
  useEffect(() => {
    if (app?.channel && !channel) setChannel(app.channel);
  }, [app?.id]);  

  const submit = async () => {
    if (!app) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/applications/${app.id}/applied`, {
        body: { channel, source: source || null, dateUnknown, appliedAtLocal: dateUnknown ? null : local, timezone: dateUnknown ? null : tz, outsideTool: outside, exportId: exportId || null, notes: notes || null },
      });
      toast("Marked as applied — submitted snapshot saved");
      onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const already = app && (app.appliedAt || app.appliedDateUnknown);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={app && app.attemptNo > 1 ? `Mark attempt #${app.attemptNo} as applied` : "Mark as applied"}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!app || !!already || !channel || !confirmed || (!dateUnknown && (!local || !tz))}>
            Confirm applied
          </Button>
        </>
      }
    >
      {ws.isLoading && <LoadingState />}
      {ws.error && <ErrorState error={ws.error} onRetry={() => ws.mutate()} />}
      {ws.data && !app && <Notice tone="red">Application attempt not found.</Notice>}
      {already && <Notice tone="amber">This attempt is already marked applied. Create a new attempt for a separate submission.</Notice>}
      {ws.data && app && !already && (
        <div className="flex flex-col gap-3">
          <Notice tone="neutral">CareerOS never submits applications. Confirm only after you have applied yourself. The selected resume version becomes a locked, submitted snapshot.</Notice>
          <Field label="Channel" required>
            {(id) => <Select id={id} value={channel} onChange={(e) => setChannel(e.target.value)} options={[{ value: "", label: "Choose…" }, ...CHANNELS.map((c) => ({ value: c.value, label: c.label }))]} />}
          </Field>
          <Field label="Source / board (optional)" hint="e.g. the job board or recruiter agency name">
            {(id) => <Input id={id} value={source} onChange={(e) => setSource(e.target.value)} maxLength={300} />}
          </Field>
          <Checkbox label="Date unknown / applied outside CareerOS earlier" checked={dateUnknown} onChange={setDateUnknown} />
          {!dateUnknown && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Applied date and time" required>
                {(id) => <Input id={id} type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} />}
              </Field>
              <Field label="Time zone" required hint="Stored as UTC plus this original zone">
                {(id) => <TimeZoneSelect id={id} value={tz} onChange={setTz} />}
              </Field>
            </div>
          )}
          <Checkbox label="Applied outside CareerOS (e.g. directly on the company site)" checked={outside} onChange={setOutside} />
          <Field label="Submitted resume file" hint={ws.data.exports.length ? "Pick the exact export you uploaded, or none/unknown." : "No exports exist yet for this job. You can still record the application without a file."}>
            {(id) => (
              <Select
                id={id}
                value={exportId}
                onChange={(e) => setExportId(e.target.value)}
                options={[
                  { value: "", label: "None / unknown" },
                  ...ws.data!.exports.map((x) => ({
                    value: x.id,
                    label: `${x.resumeVersionName} v${x.resumeVersionNo} — ${x.format.toUpperCase()} ${x.filename} — ${formatDate(x.createdAt, true)}${x.forThisJob ? "" : " (general resume)"}${x.resumeVersionStatus === "submitted" ? " [already submitted]" : ""}`,
                  })),
                ]}
              />
            )}
          </Field>
          <Field label="Notes (optional)">{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
          <Checkbox label="I confirm I submitted this application myself." checked={confirmed} onChange={setConfirmed} />
          {error && <Notice tone="red">{error}</Notice>}
        </div>
      )}
    </Dialog>
  );
}
