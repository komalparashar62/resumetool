"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ButtonLink, Checkbox, ErrorState, Field, Input, JobStatusBadge, KeyValue, LoadingState, Notice, Section, Select, Textarea, TaskStatusBadge, formatDate, toast } from "@/components/ui";
import { CHANNEL_LABEL, CHANNELS } from "@/lib/services/tracker/constants";
import { formatInZone } from "@/lib/calendar/timezone";
import { StatusControl } from "./StatusControl";
import { MarkAppliedDialog } from "./MarkAppliedDialog";
import { InterviewsPanel, type InterviewRow } from "./InterviewsPanel";
import { ContactsPanel, type ContactRow } from "./ContactsPanel";
import { TimelinePanel, type TimelineEvent } from "./TimelinePanel";
import { money } from "./common";

interface AppView {
  id: string;
  attemptNo: number;
  isPrimary: boolean;
  status: string;
  channel: string | null;
  source: string | null;
  appliedAt: string | null;
  appliedDateUnknown: boolean;
  appliedOutsideTool: boolean;
  submittedExportId: string | null;
  submittedResumeVersionId: string | null;
  jdVersionId: string | null;
  analysisVersionId: string | null;
  fitSnapshot: Record<string, any> | null;
  researchVersionId: string | null;
  interviewPlanId: string | null;
  recruiterContactId: string | null;
  followUpDate: string | null;
  notes: string | null;
  archivedAt: string | null;
  submittedExport: { id: string; available: boolean; filename?: string; format?: string; createdAt?: string; fileHash?: string; downloadUrl?: string } | null;
  submittedResumeVersion: { id: string; available: boolean; name?: string; version?: number; status?: string; localeCode?: string; createdAt?: string } | null;
}

interface Workspace {
  job: { id: string; title: string; companyName: string | null; status: string; archivedAt: string | null; analysisStatus: string; resumeStatus: string; researchStatus: string; prepStatus: string; currentJdVersionId: string | null };
  applications: AppView[];
  events: TimelineEvent[];
  interviews: InterviewRow[];
  contacts: ContactRow[];
  offers: { id: string; label: string; baseSalary: number | null; currency: string | null; frequency: string; deadline: string | null }[];
  exports: unknown[];
  latestAnalysis: { id: string; version: number; fitScore: number | null; recommendation: string | null; stale: boolean; createdAt: string } | null;
  research: { id: string; version: number; status: string; createdAt: string }[];
  plans: { id: string; version: number; status: string; createdAt: string }[];
  jdVersions: { id: string; version: number; createdAt: string }[];
}

function DetailsForm({ app, ws, onSaved }: { app: AppView; ws: Workspace; onSaved: () => void }) {
  const init = () => ({
    channel: app.channel ?? "",
    source: app.source ?? "",
    recruiterContactId: app.recruiterContactId ?? "",
    researchVersionId: app.researchVersionId ?? "",
    interviewPlanId: app.interviewPlanId ?? "",
    followUpDate: app.followUpDate ?? "",
    notes: app.notes ?? "",
    archived: !!app.archivedAt,
  });
  const [f, setF] = useState(init);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setF(init()), [app.id, app.archivedAt, app.followUpDate, app.channel]);  
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/applications/${app.id}`, {
        method: "PATCH",
        body: { channel: f.channel || null, source: f.source || null, recruiterContactId: f.recruiterContactId || null, researchVersionId: f.researchVersionId || null, interviewPlanId: f.interviewPlanId || null, followUpDate: f.followUpDate || null, notes: f.notes || null, archived: f.archived },
      });
      toast("Application details saved");
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Application details" actions={<Button variant="primary" onClick={save} loading={busy}>Save details</Button>}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Channel">{(id) => <Select id={id} value={f.channel} onChange={(e) => set("channel", e.target.value)} options={[{ value: "", label: "Not recorded" }, ...CHANNELS.map((c) => ({ value: c.value, label: c.label }))]} />}</Field>
        <Field label="Source / board">{(id) => <Input id={id} value={f.source} onChange={(e) => set("source", e.target.value)} />}</Field>
        <Field label="Follow-up date" hint="Shown as due/overdue in the tracker and on Home">{(id) => <Input id={id} type="date" value={f.followUpDate} onChange={(e) => set("followUpDate", e.target.value)} />}</Field>
        <Field label="Recruiter contact">{(id) => <Select id={id} value={f.recruiterContactId} onChange={(e) => set("recruiterContactId", e.target.value)} options={[{ value: "", label: "None" }, ...ws.contacts.map((c) => ({ value: c.id, label: `${c.name}${c.role ? ` (${c.role})` : ""}` }))]} />}</Field>
        <Field label="Company research reference">{(id) => <Select id={id} value={f.researchVersionId} onChange={(e) => set("researchVersionId", e.target.value)} options={[{ value: "", label: ws.research.length ? "None" : "No research saved" }, ...ws.research.map((r) => ({ value: r.id, label: `Research v${r.version} — ${r.status} — ${formatDate(r.createdAt)}` }))]} />}</Field>
        <Field label="Interview prep reference">{(id) => <Select id={id} value={f.interviewPlanId} onChange={(e) => set("interviewPlanId", e.target.value)} options={[{ value: "", label: ws.plans.length ? "None" : "No prep plan saved" }, ...ws.plans.map((p) => ({ value: p.id, label: `Prep plan v${p.version} — ${formatDate(p.createdAt)}` }))]} />}</Field>
        <Field label="Notes" className="sm:col-span-2 lg:col-span-3">{(id) => <Textarea id={id} value={f.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
      </div>
      <div className="mt-3">
        <Checkbox label="Archived (hidden from the pipeline by default; history is kept)" checked={f.archived} onChange={(v) => set("archived", v)} />
      </div>
      {error && (
        <div className="mt-2">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
    </Section>
  );
}

function SubmittedSnapshot({ app, events, jobId }: { app: AppView; events: TimelineEvent[]; jobId: string }) {
  const appliedEvent = events.find((e) => e.type === "applied" && e.applicationId === app.id);
  const fit = app.fitSnapshot;
  const rv = app.submittedResumeVersion;
  const ex = app.submittedExport;
  return (
    <Section title="Submitted snapshot" description="Captured when you confirmed the submission. Later resume edits or re-analysis never change it.">
      <div className="grid gap-4 lg:grid-cols-2">
        <KeyValue
          items={[
            { label: "Applied", value: app.appliedDateUnknown ? "Date unknown" : appliedEvent?.timezone ? formatInZone(app.appliedAt, appliedEvent.timezone) : formatDate(app.appliedAt, true) },
            { label: "Channel", value: app.channel ? (CHANNEL_LABEL[app.channel] ?? app.channel) : null },
            { label: "Applied outside CareerOS", value: app.appliedOutsideTool ? "Yes" : "No" },
            {
              label: "Resume version",
              value: rv ? (rv.available ? `${rv.name} v${rv.version} (${rv.status}${rv.localeCode ? `, ${rv.localeCode}` : ""})` : "Version was deleted") : "Not recorded",
            },
            {
              label: "Submitted file",
              value: ex ? (
                ex.available ? (
                  <span>
                    {ex.filename} ({ex.format?.toUpperCase()}, exported {formatDate(ex.createdAt, true)}){" "}
                    <a className="text-indigo-700 underline" href={ex.downloadUrl} download>
                      Download exact file
                    </a>
                  </span>
                ) : (
                  "The exported file was deleted"
                )
              ) : (
                "None / unknown"
              ),
            },
            { label: "JD snapshot", value: app.jdVersionId ? <Link className="text-indigo-700 underline" href={`/jobs/${jobId}/analysis`}>JD version recorded</Link> : null },
          ]}
        />
        <div>
          <h3 className="mb-1 text-sm font-medium text-slate-800">Fit at time of applying</h3>
          {fit ? (
            <KeyValue
              items={[
                { label: "Job fit", value: fit.fitScore === null || fit.fitScore === undefined ? "Not enough evidence" : `${Math.round(fit.fitScore)} / 100` },
                { label: "Assessment coverage", value: fit.assessmentCoverage === null || fit.assessmentCoverage === undefined ? null : `${Math.round(fit.assessmentCoverage * 100)}%` },
                { label: "Keyword coverage", value: fit.keywordCoverage ? (fit.keywordCoverage.percent === null ? "Unavailable" : `${fit.keywordCoverage.percent}% (${fit.keywordCoverage.matched}/${fit.keywordCoverage.total})`) : null },
                { label: "Recommendation", value: fit.recommendation ? `${fit.recommendation}${fit.recommendationReason ? ` — ${fit.recommendationReason}` : ""}` : null },
                { label: "Eligibility", value: fit.eligibilitySummary ? `${fit.eligibilitySummary.meets} met · ${fit.eligibilitySummary.doesNotMeet} not met · ${fit.eligibilitySummary.unknown} unknown` : null },
                { label: "Analysis", value: `v${fit.analysisVersion} from ${formatDate(fit.analysedAt)}${fit.stale ? " (was stale when captured)" : ""}` },
              ]}
            />
          ) : (
            <p className="text-sm text-slate-500">No analysis existed when this was marked applied.</p>
          )}
        </div>
      </div>
    </Section>
  );
}

/** Job workspace → Application tab. */
export function ApplicationWorkspace({ jobId }: { jobId: string }) {
  const ws = useApi<Workspace>(`/api/jobs/${jobId}/application`);
  const [selected, setSelected] = useState<string | null>(null);
  const [markOpen, setMarkOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  const apps = ws.data?.applications ?? [];
  const app = useMemo(() => apps.find((a) => a.id === selected) ?? apps.find((a) => a.isPrimary) ?? apps[0], [apps, selected]);
  const attemptNoById = useMemo(() => Object.fromEntries(apps.map((a) => [a.id, a.attemptNo])), [apps]);
  const refresh = () => void ws.mutate();

  if (ws.isLoading) return <LoadingState label="Loading application…" />;
  if (ws.error) return <ErrorState error={ws.error} onRetry={refresh} />;
  if (!ws.data || !app) return null;
  const d = ws.data;
  const applied = !!app.appliedAt || app.appliedDateUnknown;
  const anyFailed = [d.job.analysisStatus, d.job.resumeStatus, d.job.researchStatus, d.job.prepStatus].includes("failed");

  const newAttempt = async () => {
    setCreating(true);
    try {
      const r = await api<{ application: AppView }>("/api/applications", { body: { jobId } });
      toast(`Attempt #${r.application.attemptNo} created`);
      setSelected(r.application.id);
      refresh();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Application</h2>
        <div className="flex flex-wrap items-center gap-2">
          {apps.length > 1 && (
            <Field label="Attempt" className="w-56">
              {(id) => <Select id={id} value={app.id} onChange={(e) => setSelected(e.target.value)} options={apps.map((a) => ({ value: a.id, label: `Attempt #${a.attemptNo}${a.isPrimary ? " (primary)" : ""} — ${a.status}` }))} />}
            </Field>
          )}
          <Button onClick={newAttempt} loading={creating}>
            New application attempt
          </Button>
        </div>
      </div>
      {anyFailed && <Notice tone="amber">An AI task for this job failed. Existing results are unchanged and you can keep tracking this application manually.</Notice>}
      {app.archivedAt && <Notice tone="neutral">This attempt is archived (archived {formatDate(app.archivedAt)}).</Notice>}

      <Section title={apps.length > 1 ? `Status — attempt #${app.attemptNo}` : "Status"} description="Move to any stage — manual jumps are allowed and logged with a timestamp. Closed outcomes can be reopened with a reason.">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex items-center gap-2 text-sm">
            Current: <JobStatusBadge status={app.status} />
          </div>
          <div className="w-48">
            <StatusControl jobId={jobId} applicationId={app.id} status={app.status} applied={applied} label="Change application status" onChanged={refresh} />
          </div>
          <div className="w-48">
            <StatusControl jobId={jobId} applicationId={app.id} status={app.status} applied={applied} label="Record status change with date and note" withDate onChanged={refresh} />
            <p className="mt-0.5 text-xs text-slate-500">With date &amp; note</p>
          </div>
          {!applied && (
            <Button variant="primary" onClick={() => setMarkOpen(true)}>
              Mark applied…
            </Button>
          )}
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Job status is separate from task status. Tasks: analysis <TaskStatusBadge status={d.job.analysisStatus} /> resume <TaskStatusBadge status={d.job.resumeStatus} /> research <TaskStatusBadge status={d.job.researchStatus} /> prep <TaskStatusBadge status={d.job.prepStatus} />
        </p>
        <MarkAppliedDialog open={markOpen} onClose={() => setMarkOpen(false)} jobId={jobId} applicationId={app.id} onDone={refresh} />
      </Section>

      {applied ? (
        <SubmittedSnapshot app={app} events={d.events} jobId={jobId} />
      ) : (
        <Notice tone="neutral" title="Not marked applied yet">
          CareerOS never sends applications. When you have applied, use “Mark applied” to record the channel, date and the exact resume file you submitted.
          {d.latestAnalysis ? ` The latest analysis (v${d.latestAnalysis.version}) will be captured as the fit snapshot.` : " No analysis exists yet; you can still record the application."}
        </Notice>
      )}

      <DetailsForm app={app} ws={d} onSaved={refresh} />
      <InterviewsPanel jobId={jobId} applicationId={app.id} interviews={d.interviews.filter((i) => !i.applicationId || i.applicationId === app.id || apps.length === 1)} jobStatus={app.status} onChanged={refresh} />
      <ContactsPanel jobId={jobId} contacts={d.contacts} recruiterContactId={app.recruiterContactId} onChanged={refresh} />

      <Section title="Offers for this job" actions={<ButtonLink href={`/tracker/offers?jobId=${jobId}`}>{d.offers.length ? "Compare & negotiate" : "Record an offer"}</ButtonLink>}>
        {d.offers.length ? (
          <ul className="space-y-1 text-sm">
            {d.offers.map((o) => (
              <li key={o.id}>
                <span className="font-medium">{o.label}</span> — {money(o.baseSalary, o.currency)} {o.frequency}
                {o.deadline && (
                  <>
                    {" "}
                    <Badge tone="amber">Decide by {o.deadline}</Badge>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No offers recorded.</p>
        )}
      </Section>

      <TimelinePanel jobId={jobId} applicationId={app.id} events={d.events} attemptNoById={attemptNoById} onChanged={refresh} />
    </div>
  );
}
