"use client";
import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Button, Dialog, Field, Input, JOB_STATUSES, JOB_STATUS_LABEL, Notice, Select, Textarea, toast } from "@/components/ui";
import { TERMINAL_STATUSES } from "@/lib/services/tracker/constants";
import { MarkAppliedDialog } from "./MarkAppliedDialog";
import { browserTimeZone, TimeZoneSelect } from "./common";

const isTerminal = (s: string) => (TERMINAL_STATUSES as readonly string[]).includes(s);

/**
 * Accessible status menu (a labelled <select>, not drag-only). Choosing "Applied" opens the explicit
 * Mark-applied confirmation; reopening a terminal outcome asks for a reason.
 */
export function StatusControl({ jobId, applicationId, status, applied, label, onChanged, withDate }: { jobId: string; applicationId?: string | null; status: string; applied: boolean; label: string; onChanged: () => void; withDate?: boolean }) {
  const [pending, setPending] = useState<string | null>(null);
  const [markOpen, setMarkOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [local, setLocal] = useState("");
  const [tz, setTz] = useState("UTC");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (to: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/jobs/${jobId}/status`, { body: { status: to, applicationId: applicationId ?? null, ...extra } });
      toast(`Status set to ${JOB_STATUS_LABEL[to] ?? to}`);
      setPending(null);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
      if (!pending) toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };

  const choose = (to: string) => {
    if (to === status) return;
    setError(null);
    if (to === "applied" && !applied) {
      setMarkOpen(true);
      return;
    }
    if ((isTerminal(status) && !isTerminal(to)) || withDate) {
      setReason("");
      setNote("");
      setLocal("");
      setTz(browserTimeZone());
      setPending(to);
      return;
    }
    void send(to);
  };

  const reopening = pending !== null && isTerminal(status) && !isTerminal(pending);
  return (
    <>
      <Select aria-label={label} value={status} disabled={busy} onChange={(e) => choose(e.target.value)} options={JOB_STATUSES.map((s) => ({ value: s, label: JOB_STATUS_LABEL[s] }))} className="py-1 text-xs" />
      <MarkAppliedDialog open={markOpen} onClose={() => setMarkOpen(false)} jobId={jobId} applicationId={applicationId} onDone={onChanged} />
      <Dialog
        open={pending !== null}
        onClose={() => setPending(null)}
        title={reopening ? `Reopen as ${JOB_STATUS_LABEL[pending!] ?? pending}` : `Change status to ${JOB_STATUS_LABEL[pending ?? ""] ?? pending}`}
        footer={
          <>
            <Button onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="primary" loading={busy} disabled={reopening && !reason.trim()} onClick={() => send(pending!, { reason: reason || null, note: note || null, occurredAtLocal: local || null, timezone: local ? tz : null })}>
              Save status
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {reopening && <Notice tone="amber">This application had a closed outcome. Reopening is logged with your reason.</Notice>}
          {reopening && (
            <Field label="Reason for reopening" required>
              {(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />}
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="When did this happen? (optional)" hint="Leave empty to use now">
              {(id) => <Input id={id} type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} />}
            </Field>
            <Field label="Time zone">{(id) => <TimeZoneSelect id={id} value={tz} onChange={setTz} />}</Field>
          </div>
          <Field label="Note (optional)">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          {error && <Notice tone="red">{error}</Notice>}
        </div>
      </Dialog>
    </>
  );
}
