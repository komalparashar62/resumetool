"use client";
import { InterviewCalendar } from "@/components/integrations/InterviewCalendar";
import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, Dialog, EmptyState, Field, Input, Notice, Section, Select, Textarea, toast } from "@/components/ui";
import { INTERVIEW_OUTCOMES, INTERVIEW_STATUSES, ROUND_TYPE_LABEL, ROUND_TYPES } from "@/lib/services/tracker/constants";
import { formatInZone, utcToZonedLocal } from "@/lib/calendar/timezone";
import { browserTimeZone, numOrNull, TimeZoneSelect } from "./common";

export interface InterviewRow {
  id: string;
  applicationId: string | null;
  roundName: string;
  roundType: string | null;
  scheduledAt: string | null;
  timezone: string | null;
  durationMinutes: number | null;
  location: string | null;
  status: string;
  outcome: string | null;
  notes: string | null;
  calendarEventId: string | null;
}

interface FormState {
  roundName: string;
  roundType: string;
  scheduledLocal: string;
  timezone: string;
  duration: string;
  location: string;
  status: string;
  outcome: string;
  notes: string;
  setStatusInterviewing: boolean;
}

function toForm(iv: InterviewRow | null): FormState {
  const tz = iv?.timezone || browserTimeZone();
  return {
    roundName: iv?.roundName ?? "",
    roundType: iv?.roundType ?? "",
    scheduledLocal: iv?.scheduledAt ? utcToZonedLocal(iv.scheduledAt, tz) : "",
    timezone: tz,
    duration: iv?.durationMinutes ? String(iv.durationMinutes) : "",
    location: iv?.location ?? "",
    status: iv?.status ?? "scheduled",
    outcome: iv?.outcome ?? "",
    notes: iv?.notes ?? "",
    setStatusInterviewing: false,
  };
}

/** Interview rounds with UTC + original zone storage and credential-free .ics download. */
export function InterviewsPanel({ jobId, applicationId, interviews, jobStatus, onChanged }: { jobId: string; applicationId: string | null; interviews: InterviewRow[]; jobStatus: string; onChanged: () => void }) {
  const [editing, setEditing] = useState<InterviewRow | "new" | null>(null);
  const [form, setForm] = useState<FormState>(toForm(null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<InterviewRow | null>(null);

  const open = (iv: InterviewRow | "new") => {
    setForm(toForm(iv === "new" ? null : iv));
    setError(null);
    setEditing(iv);
  };
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    setBusy(true);
    setError(null);
    const payload = {
      roundName: form.roundName,
      roundType: form.roundType || null,
      scheduledLocal: form.scheduledLocal || null,
      timezone: form.timezone || null,
      durationMinutes: numOrNull(form.duration),
      location: form.location || null,
      status: form.status,
      outcome: form.outcome || null,
      notes: form.notes || null,
      setStatusInterviewing: form.setStatusInterviewing,
    };
    try {
      if (editing === "new") await api("/api/interviews", { body: { ...payload, jobId, applicationId } });
      else if (editing) await api(`/api/interviews/${editing.id}`, { method: "PATCH", body: payload });
      toast("Interview saved");
      setEditing(null);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/interviews/${deleting.id}`, { method: "DELETE" });
      toast("Interview deleted");
      setDeleting(null);
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };

  const now = new Date().toISOString();
  return (
    <Section title="Interview rounds" description="Times are stored in UTC with the original time zone. Reminders are in-app; download a calendar file to add it to any calendar." actions={<Button onClick={() => open("new")}>Add round</Button>}>
      {interviews.length === 0 ? (
        <EmptyState title="No interview rounds recorded" description="Add rounds as they are scheduled — you can record a round even if earlier stages were skipped." />
      ) : (
        <ul className="divide-y divide-slate-100">
          {interviews.map((iv) => (
            <li key={iv.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
              <div>
                <p className="font-medium text-slate-900">
                  {iv.roundName} {iv.roundType && <span className="font-normal text-slate-600">· {ROUND_TYPE_LABEL[iv.roundType] ?? iv.roundType}</span>}
                </p>
                <p className="text-slate-700">{formatInZone(iv.scheduledAt, iv.timezone)}{iv.durationMinutes ? ` · ${iv.durationMinutes} min` : ""}</p>
                {iv.location && <p className="text-xs text-slate-600">{iv.location}</p>}
                <div className="mt-1 flex flex-wrap gap-1">
                  <Badge tone={iv.status === "completed" ? "green" : iv.status === "cancelled" ? "neutral" : "blue"}>{iv.status}</Badge>
                  {iv.status === "scheduled" && iv.scheduledAt && iv.scheduledAt < now && <Badge tone="amber">Past — record outcome</Badge>}
                  {iv.outcome && <Badge tone="violet">Outcome: {INTERVIEW_OUTCOMES.find((o) => o.value === iv.outcome)?.label ?? iv.outcome}</Badge>}
                </div>
                {iv.notes && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{iv.notes}</p>}
              </div>
              <div className="flex flex-wrap gap-1">
                {iv.scheduledAt ? (
                  <InterviewCalendar interviewId={iv.id} />
                ) : (
                  <span className="px-2 py-1 text-xs text-slate-500">Add a time to download .ics</span>
                )}
                <Button variant="ghost" onClick={() => open(iv)}>
                  Edit
                </Button>
                <Button variant="ghost" onClick={() => setDeleting(iv)}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Add interview round" : "Edit interview round"}
        footer={
          <>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button variant="primary" onClick={save} loading={busy} disabled={!form.roundName.trim() || (!!form.scheduledLocal && !form.timezone)}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Round name" required>{(id) => <Input id={id} value={form.roundName} onChange={(e) => set("roundName", e.target.value)} maxLength={200} />}</Field>
          <Field label="Round type">{(id) => <Select id={id} value={form.roundType} onChange={(e) => set("roundType", e.target.value)} options={[{ value: "", label: "Not specified" }, ...ROUND_TYPES.map((r) => ({ value: r.value, label: r.label }))]} />}</Field>
          <Field label="Date and time (local to the zone)">{(id) => <Input id={id} type="datetime-local" value={form.scheduledLocal} onChange={(e) => set("scheduledLocal", e.target.value)} />}</Field>
          <Field label="Time zone" hint="Original IANA zone of the interview">{(id) => <TimeZoneSelect id={id} value={form.timezone} onChange={(v) => set("timezone", v)} />}</Field>
          <Field label="Duration (minutes)">{(id) => <Input id={id} type="number" min={1} max={1440} value={form.duration} onChange={(e) => set("duration", e.target.value)} />}</Field>
          <Field label="Location or meeting link">{(id) => <Input id={id} value={form.location} onChange={(e) => set("location", e.target.value)} />}</Field>
          <Field label="Status">{(id) => <Select id={id} value={form.status} onChange={(e) => set("status", e.target.value)} options={INTERVIEW_STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))} />}</Field>
          <Field label="Outcome">{(id) => <Select id={id} value={form.outcome} onChange={(e) => set("outcome", e.target.value)} options={[{ value: "", label: "Not recorded" }, ...INTERVIEW_OUTCOMES.map((o) => ({ value: o.value, label: o.label }))]} />}</Field>
          <Field label="Notes" className="sm:col-span-2">{(id) => <Textarea id={id} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
          {jobStatus !== "interviewing" && <Checkbox label="Also set the application status to Interviewing" checked={form.setStatusInterviewing} onChange={(v) => set("setStatusInterviewing", v)} />}
        </div>
        {error && (
          <div className="mt-3">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
      </Dialog>
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} loading={busy} danger title="Delete interview round?" confirmLabel="Delete" impact={<p>“{deleting?.roundName}” will be removed. The timeline keeps a record that it was deleted. Analytics recalculate without this round.</p>} />
    </Section>
  );
}
