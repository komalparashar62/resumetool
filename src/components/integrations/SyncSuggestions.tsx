"use client";
import { useState } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Dialog, EmptyState, ErrorState, Field, Input, JOB_STATUS_LABEL, JOB_STATUSES, JobStatusBadge, LoadingState, Section, Select, Textarea, formatDate, toast } from "@/components/ui";

interface Suggestion {
  id: string;
  provider: string;
  kind: "recruiter_message" | "interview_event" | "status_update";
  summary: string;
  payload: { from?: string | null; fromEmail?: string | null; subject?: string; date?: string | null; snippet?: string; matchedBy?: string };
  jobId: string | null;
  jobTitle: string | null;
  companyName: string | null;
  jobStatus: string | null;
  status: string;
  createdAt: string;
}
const KIND_LABEL: Record<string, string> = { recruiter_message: "Recruiter message", interview_event: "Possible interview", status_update: "Possible status update" };

/** Pending suggestions from Gmail sync. Accepting always asks the user which action to take. */
export function SyncSuggestions({ version }: { version?: number }) {
  const { data, error, isLoading, mutate } = useApi<{ suggestions: Suggestion[] }>(`/api/sync-suggestions?v=${version ?? 0}`);
  const [accepting, setAccepting] = useState<Suggestion | null>(null);
  const [action, setAction] = useState<"set_status" | "add_note" | "acknowledge">("add_note");
  const [status, setStatus] = useState("screening");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const open = (s: Suggestion) => {
    setAccepting(s);
    setAction(s.kind === "recruiter_message" ? "add_note" : s.kind === "interview_event" ? "set_status" : "add_note");
    setStatus(s.kind === "interview_event" ? "interviewing" : "screening");
    setReason("");
    setNote(`Email ${s.payload.date ? `(${formatDate(s.payload.date)}) ` : ""}from ${s.payload.from ?? s.payload.fromEmail ?? "unknown"}: “${s.payload.subject ?? ""}”`);
  };

  return (
    <Section title="Email suggestions" description="Possible recruiter messages, interview invitations and status updates found by Gmail sync. Nothing changes until you choose an action.">
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && data.suggestions.length === 0 && <EmptyState title="No pending suggestions" description="Run “Sync Gmail now” after connecting Google. Only messages matching your saved jobs’ companies are suggested." />}
      {data && data.suggestions.length > 0 && (
        <ul className="flex flex-col gap-2">
          {data.suggestions.map((s) => (
            <li key={s.id} className="rounded-md border border-slate-200 p-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={s.kind === "interview_event" ? "violet" : s.kind === "status_update" ? "amber" : "blue"}>{KIND_LABEL[s.kind]}</Badge>
                    {s.jobId && (
                      <Link className="underline" href={`/jobs/${s.jobId}`}>
                        {s.jobTitle}
                        {s.companyName ? ` — ${s.companyName}` : ""}
                      </Link>
                    )}
                    {s.jobStatus && <JobStatusBadge status={s.jobStatus} />}
                  </div>
                  <p className="mt-1 font-medium">{s.payload.subject}</p>
                  <p className="text-xs text-slate-600">
                    From {s.payload.from ?? s.payload.fromEmail ?? "unknown"} · {s.payload.date ? formatDate(s.payload.date, true) : "date unknown"} · matched by company {s.payload.matchedBy ?? "name"}
                  </p>
                  {s.payload.snippet && <p className="mt-1 text-slate-700">{s.payload.snippet}</p>}
                </div>
                <div className="flex gap-1.5">
                  <Button variant="primary" onClick={() => open(s)}>
                    Accept…
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      try {
                        await api(`/api/sync-suggestions/${s.id}`, { method: "PATCH", body: { action: "dismiss" } });
                        mutate();
                      } catch (e) {
                        toast(errorMessage(e), "red");
                      }
                    }}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={!!accepting}
        onClose={() => setAccepting(null)}
        title="What should CareerOS do?"
        footer={
          <>
            <Button onClick={() => setAccepting(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                if (!accepting) return;
                setBusy(true);
                try {
                  const apply = action === "set_status" ? { type: "set_status", status, reason: reason || null, occurredAt: accepting.payload.date ?? null } : action === "add_note" ? { type: "add_note", text: note } : { type: "acknowledge" };
                  await api(`/api/sync-suggestions/${accepting.id}`, { method: "PATCH", body: { action: "accept", apply } });
                  toast("Done");
                  setAccepting(null);
                  mutate();
                } catch (e) {
                  toast(errorMessage(e), "red");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Confirm
            </Button>
          </>
        }
      >
        {accepting && (
          <div className="flex flex-col gap-3 text-sm">
            <p>
              <b>{accepting.payload.subject}</b> — {accepting.jobTitle}
              {accepting.companyName ? ` at ${accepting.companyName}` : ""}
            </p>
            <fieldset className="flex flex-col gap-1">
              <legend className="font-medium text-slate-700">Action</legend>
              {(
                [
                  ["add_note", "Add a note to the application timeline"],
                  ["set_status", "Update the tracker status"],
                  ["acknowledge", "Mark as handled (no change)"],
                ] as const
              ).map(([v, l]) => (
                <label key={v} className="flex items-center gap-2">
                  <input type="radio" name="suggestion-action" checked={action === v} onChange={() => setAction(v)} /> {l}
                </label>
              ))}
            </fieldset>
            {action === "set_status" && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Field label="New status" hint={accepting.jobStatus ? `Currently ${JOB_STATUS_LABEL[accepting.jobStatus] ?? accepting.jobStatus}` : undefined}>
                  {(id) => <Select id={id} value={status} onChange={(e) => setStatus(e.target.value)} options={JOB_STATUSES.map((s) => ({ value: s, label: JOB_STATUS_LABEL[s] }))} />}
                </Field>
                <Field label="Reason (required to reopen a closed application)">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
              </div>
            )}
            {action === "add_note" && <Field label="Note">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>}
            <p className="text-xs text-slate-500">Interview invitations are not added to your calendar automatically — record the interview in the tracker, then use “Add to Google Calendar” or download the .ics file.</p>
          </div>
        )}
      </Dialog>
    </Section>
  );
}
