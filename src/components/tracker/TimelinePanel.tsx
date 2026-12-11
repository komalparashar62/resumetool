"use client";
import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Badge, Button, EmptyState, Field, Input, JOB_STATUS_LABEL, Notice, Section, Select, Textarea, formatDate, toast } from "@/components/ui";
import { EVENT_LABEL, RESPONSE_KINDS, CHANNEL_LABEL } from "@/lib/services/tracker/constants";
import { formatInZone } from "@/lib/calendar/timezone";
import { browserTimeZone, TimeZoneSelect } from "./common";

export interface TimelineEvent {
  id: string;
  applicationId: string | null;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  occurredAt: string;
  timezone: string | null;
  reason: string | null;
  payload: Record<string, any>;
  createdAt: string;
}

function describe(e: TimelineEvent): string {
  const p = e.payload ?? {};
  switch (e.type) {
    case "status_change":
    case "reopen":
      return `${e.fromStatus ? (JOB_STATUS_LABEL[e.fromStatus] ?? e.fromStatus) + " → " : ""}${JOB_STATUS_LABEL[e.toStatus ?? ""] ?? e.toStatus ?? ""}${p.automatic ? " (automatic)" : ""}${p.note ? ` — ${p.note}` : ""}`;
    case "applied":
      return `Applied via ${CHANNEL_LABEL[p.channel] ?? p.channel ?? "unknown channel"}${p.dateUnknown ? " (date unknown)" : ""}${p.outsideTool ? ", outside CareerOS" : ""}${p.exportFilename ? ` — file ${p.exportFilename}` : " — no file recorded"}`;
    case "note":
      return String(p.text ?? "");
    case "response":
      return `${RESPONSE_KINDS.find((k) => k.value === p.responseKind)?.label ?? "Response"}: ${p.text ?? ""}`;
    case "interview":
      return `${p.roundName ?? "Interview"} ${p.action ?? ""}${p.status ? ` · status ${p.status}` : ""}${p.outcome ? ` · outcome ${p.outcome}` : ""}`;
    case "offer":
      return `${p.label ?? "Offer"} ${p.action ?? ""}${p.deadline ? ` · deadline ${p.deadline}` : ""}`;
    case "follow_up":
      return p.followUpDate ? `Follow-up set for ${p.followUpDate}` : "Follow-up cleared";
    case "outreach_sent":
      return String(p.summary ?? p.text ?? "Outreach marked as sent");
    default:
      return String(p.text ?? p.note ?? p.summary ?? "");
  }
}

/** Per-job event history (status changes, applied, responses, interviews, offers, outreach) plus manual notes/responses. */
export function TimelinePanel({ jobId, applicationId, events, attemptNoById, onChanged }: { jobId: string; applicationId: string | null; events: TimelineEvent[]; attemptNoById: Record<string, number>; onChanged: () => void }) {
  const [type, setType] = useState<"note" | "response">("note");
  const [text, setText] = useState("");
  const [kind, setKind] = useState("other");
  const [local, setLocal] = useState("");
  const [tz, setTz] = useState(browserTimeZone());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const multi = Object.keys(attemptNoById).length > 1;

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/jobs/${jobId}/application/events`, { body: { applicationId, type, text, responseKind: type === "response" ? kind : null, occurredAtLocal: local || null, timezone: local ? tz : null } });
      setText("");
      setLocal("");
      toast(type === "note" ? "Note added" : "Response recorded");
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Timeline" description="Every status change, submission, response, interview and offer, newest first.">
      <div className="mb-4 rounded-md border border-slate-200 p-3">
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Add">
            {(id) => (
              <Select
                id={id}
                value={type}
                onChange={(e) => setType(e.target.value as "note" | "response")}
                options={[
                  { value: "note", label: "Note" },
                  { value: "response", label: "Response received" },
                ]}
              />
            )}
          </Field>
          {type === "response" && <Field label="Response type">{(id) => <Select id={id} value={kind} onChange={(e) => setKind(e.target.value)} options={RESPONSE_KINDS.map((k) => ({ value: k.value, label: k.label }))} />}</Field>}
          <Field label="When (optional)">{(id) => <Input id={id} type="datetime-local" value={local} onChange={(e) => setLocal(e.target.value)} />}</Field>
          <Field label="Time zone">{(id) => <TimeZoneSelect id={id} value={tz} onChange={setTz} />}</Field>
        </div>
        <div className="mt-3">
          <Field label={type === "note" ? "Note" : "What did they say?"}>{(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        </div>
        {error && (
          <div className="mt-2">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
        <div className="mt-2 flex justify-end">
          <Button variant="primary" onClick={add} loading={busy} disabled={!text.trim()}>
            Add to timeline
          </Button>
        </div>
      </div>
      {events.length === 0 ? (
        <EmptyState title="No events yet" />
      ) : (
        <ol className="space-y-2">
          {events.map((e) => (
            <li key={e.id} className="border-l-2 border-slate-200 pl-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={e.type === "reopen" ? "amber" : e.type === "applied" ? "violet" : e.type === "response" ? "green" : "neutral"}>{EVENT_LABEL[e.type] ?? e.type}</Badge>
                <time dateTime={e.occurredAt} className="text-xs text-slate-600">
                  {e.timezone ? formatInZone(e.occurredAt, e.timezone) : formatDate(e.occurredAt, true)}
                </time>
                {multi && e.applicationId && attemptNoById[e.applicationId] && <span className="text-xs text-slate-500">Attempt #{attemptNoById[e.applicationId]}</span>}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap text-slate-800">{describe(e)}</p>
              {e.reason && <p className="text-xs text-slate-600">Reason: {e.reason}</p>}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
