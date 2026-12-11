"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useApi } from "@/lib/client/api";
import { Badge, ButtonLink, Checkbox, EmptyState, ErrorState, Field, Input, JOB_STATUSES, JOB_STATUS_LABEL, JobStatusBadge, LoadingState, Notice, PageHeader, Section, Select, TabPanel, Table, Tabs, formatDate } from "@/components/ui";
import { CHANNEL_LABEL, CHANNELS } from "@/lib/services/tracker/constants";
import { formatInZone } from "@/lib/calendar/timezone";
import { StatusControl } from "./StatusControl";
import { TrackerNav } from "./common";

interface Row {
  jobId: string;
  title: string;
  companyName: string | null;
  locationText: string | null;
  status: string;
  statusChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  applicationId: string | null;
  attempts: number;
  channel: string | null;
  appliedAt: string | null;
  appliedDateUnknown: boolean;
  followUpDate: string | null;
  nextInterview: { id: string; roundName: string; scheduledAt: string; timezone: string | null } | null;
}

interface DuplicateGroup {
  reason: "flagged_duplicate" | "same_canonical_url" | "same_content";
  key: string;
  reviewed: boolean;
  jobs: { id: string; title: string; companyName: string | null; status: string; createdAt: string; duplicateDecision: string | null; archived: boolean }[];
}

const REASON_LABEL: Record<DuplicateGroup["reason"], string> = {
  flagged_duplicate: "Flagged as possible duplicate at intake",
  same_canonical_url: "Same job URL",
  same_content: "Identical job description text",
};

const SORTS = [
  { value: "updated", label: "Recently updated" },
  { value: "created", label: "Recently saved" },
  { value: "applied", label: "Applied date (newest)" },
  { value: "company", label: "Company (A–Z)" },
  { value: "status", label: "Status (pipeline order)" },
  { value: "followup", label: "Follow-up date (soonest)" },
];

export function PipelineClient() {
  const rows = useApi<{ rows: Row[] }>("/api/applications");
  const dups = useApi<{ groups: DuplicateGroup[] }>("/api/applications/duplicates");
  const due = useApi<{ upcomingInterviews: any[]; overdueFollowUps: any[]; dueFollowUps: any[] }>("/api/interviews/due");
  const [view, setView] = useState("kanban");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [channel, setChannel] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [sort, setSort] = useState("updated");

  const refresh = () => {
    void rows.mutate();
    void due.mutate();
  };

  const companies = useMemo(() => [...new Set((rows.data?.rows ?? []).map((r) => r.companyName).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b)), [rows.data]);

  const filtered = useMemo(() => {
    const list = (rows.data?.rows ?? []).filter((r) => {
      if (!showArchived && r.archived) return false;
      if (q && !`${r.title} ${r.companyName ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
      if (status && r.status !== status) return false;
      if (company && r.companyName !== company) return false;
      if (location && !(r.locationText ?? "").toLowerCase().includes(location.toLowerCase())) return false;
      if (channel && (channel === "__unknown" ? !!r.channel : r.channel !== channel)) return false;
      if (from || to) {
        if (!r.appliedAt) return false;
        const d = r.appliedAt.slice(0, 10);
        if (from && d < from) return false;
        if (to && d > to) return false;
      }
      return true;
    });
    const order = Object.fromEntries(JOB_STATUSES.map((s, i) => [s, i]));
    const cmp: Record<string, (a: Row, b: Row) => number> = {
      updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      created: (a, b) => b.createdAt.localeCompare(a.createdAt),
      applied: (a, b) => (b.appliedAt ?? "").localeCompare(a.appliedAt ?? ""),
      company: (a, b) => (a.companyName ?? "~").localeCompare(b.companyName ?? "~"),
      status: (a, b) => order[a.status] - order[b.status],
      followup: (a, b) => (a.followUpDate ?? "9999").localeCompare(b.followUpDate ?? "9999"),
    };
    return [...list].sort(cmp[sort]);
  }, [rows.data, q, status, company, location, channel, from, to, showArchived, sort]);

  const activeDups = (dups.data?.groups ?? []).filter((g) => !g.reviewed);

  return (
    <div>
      <PageHeader title="Application Tracker" description="Your pipeline across saved jobs. Status changes are logged with timestamps; nothing is ever sent on your behalf." />
      <TrackerNav />
      {(due.data?.upcomingInterviews.length || due.data?.overdueFollowUps.length || due.data?.dueFollowUps.length) ? (
        <Section title="Due soon" className="mb-4">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <h3 className="mb-1 text-sm font-medium text-slate-800">Upcoming interviews (14 days)</h3>
              {due.data!.upcomingInterviews.length ? (
                <ul className="space-y-1 text-sm">
                  {due.data!.upcomingInterviews.map((i) => (
                    <li key={i.id}>
                      <Link className="text-indigo-700 underline" href={`/jobs/${i.jobId}/application`}>
                        {i.roundName} — {i.companyName ?? i.jobTitle}
                      </Link>
                      <span className="block text-xs text-slate-600">{formatInZone(i.scheduledAt, i.timezone)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">None scheduled.</p>
              )}
            </div>
            <div>
              <h3 className="mb-1 text-sm font-medium text-slate-800">Overdue follow-ups</h3>
              {due.data!.overdueFollowUps.length ? (
                <ul className="space-y-1 text-sm">
                  {due.data!.overdueFollowUps.map((f) => (
                    <li key={f.applicationId}>
                      <Badge tone="red">Overdue {f.daysOverdue}d</Badge>{" "}
                      <Link className="text-indigo-700 underline" href={`/jobs/${f.jobId}/application`}>
                        {f.jobTitle}
                        {f.companyName ? ` — ${f.companyName}` : ""}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">Nothing overdue.</p>
              )}
            </div>
            <div>
              <h3 className="mb-1 text-sm font-medium text-slate-800">Follow-ups due (7 days)</h3>
              {due.data!.dueFollowUps.length ? (
                <ul className="space-y-1 text-sm">
                  {due.data!.dueFollowUps.map((f) => (
                    <li key={f.applicationId}>
                      <Badge tone="amber">Due {f.followUpDate}</Badge>{" "}
                      <Link className="text-indigo-700 underline" href={`/jobs/${f.jobId}/application`}>
                        {f.jobTitle}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">Nothing due this week.</p>
              )}
            </div>
          </div>
        </Section>
      ) : null}

      {activeDups.length > 0 && (
        <Section title="Possible duplicates to review" description="Shown for review only — nothing is merged or deleted automatically. Open each job to decide." className="mb-4">
          <ul className="space-y-3">
            {activeDups.map((g) => (
              <li key={`${g.reason}-${g.key}`} className="rounded-md border border-slate-200 p-2">
                <p className="text-xs font-medium text-slate-600">{REASON_LABEL[g.reason]}</p>
                <ul className="mt-1 flex flex-wrap gap-2 text-sm">
                  {g.jobs.map((j) => (
                    <li key={j.id} className="flex items-center gap-1">
                      <Link className="text-indigo-700 underline" href={`/jobs/${j.id}`}>
                        {j.title}
                        {j.companyName ? ` — ${j.companyName}` : ""}
                      </Link>
                      <JobStatusBadge status={j.status} />
                      <span className="text-xs text-slate-500">saved {formatDate(j.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {dups.error && <ErrorState title="Could not load duplicate review" error={dups.error} onRetry={() => dups.mutate()} />}

      <Section className="mb-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Search">{(id) => <Input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Role or company" />}</Field>
          <Field label="Status">
            {(id) => <Select id={id} value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "", label: "All statuses" }, ...JOB_STATUSES.map((s) => ({ value: s, label: JOB_STATUS_LABEL[s] }))]} />}
          </Field>
          <Field label="Company">{(id) => <Select id={id} value={company} onChange={(e) => setCompany(e.target.value)} options={[{ value: "", label: "All companies" }, ...companies.map((c) => ({ value: c, label: c }))]} />}</Field>
          <Field label="Location contains">{(id) => <Input id={id} value={location} onChange={(e) => setLocation(e.target.value)} />}</Field>
          <Field label="Channel">
            {(id) => <Select id={id} value={channel} onChange={(e) => setChannel(e.target.value)} options={[{ value: "", label: "All channels" }, ...CHANNELS.map((c) => ({ value: c.value, label: c.label })), { value: "__unknown", label: "Not recorded" }]} />}
          </Field>
          <Field label="Applied from">{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="Applied to">{(id) => <Input id={id} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          <Field label="Sort">{(id) => <Select id={id} value={sort} onChange={(e) => setSort(e.target.value)} options={SORTS} />}</Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Checkbox label="Show archived" checked={showArchived} onChange={setShowArchived} />
          <p className="text-xs text-slate-500" aria-live="polite">
            {filtered.length} of {rows.data?.rows.length ?? 0} jobs shown
          </p>
        </div>
      </Section>

      <Tabs
        label="Pipeline view"
        active={view}
        onChange={setView}
        tabs={[
          { id: "kanban", label: "Board" },
          { id: "list", label: "List" },
        ]}
      />
      {rows.isLoading && <LoadingState label="Loading pipeline…" />}
      {rows.error && <ErrorState error={rows.error} onRetry={() => rows.mutate()} />}
      {rows.data && rows.data.rows.length === 0 && (
        <EmptyState title="No saved jobs yet" description="Save a job in Job Intelligence; it appears here as Saved and moves through your pipeline as you work on it." action={<ButtonLink href="/jobs" variant="primary">Go to Job Intelligence</ButtonLink>} />
      )}
      {rows.data && rows.data.rows.length > 0 && filtered.length === 0 && <Notice tone="neutral">No jobs match these filters.</Notice>}
      {rows.data && filtered.length > 0 && (
        <>
          <TabPanel id="kanban" active={view}>
            <div className="flex gap-3 overflow-x-auto pb-3">
              {JOB_STATUSES.map((s) => {
                const col = filtered.filter((r) => r.status === s);
                return (
                  <section key={s} aria-labelledby={`col-${s}`} className="w-60 shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-2">
                    <h2 id={`col-${s}`} className="mb-2 flex items-center justify-between text-sm font-semibold text-slate-800">
                      {JOB_STATUS_LABEL[s]} <span className="text-xs font-normal text-slate-500">{col.length}</span>
                    </h2>
                    <ul className="flex flex-col gap-2">
                      {col.map((r) => (
                        <li key={r.jobId} className="rounded-md border border-slate-200 bg-white p-2 text-sm">
                          <Link href={`/jobs/${r.jobId}/application`} className="font-medium text-slate-900 hover:underline">
                            {r.title}
                          </Link>
                          <p className="text-xs text-slate-600">{r.companyName ?? "Company unknown"}</p>
                          {r.locationText && <p className="text-xs text-slate-500">{r.locationText}</p>}
                          <div className="mt-1 flex flex-wrap gap-1">
                            {r.archived && <Badge>Archived</Badge>}
                            {r.attempts > 1 && <Badge tone="blue">{r.attempts} attempts</Badge>}
                            {r.nextInterview && <Badge tone="amber">Interview {formatDate(r.nextInterview.scheduledAt)}</Badge>}
                            {r.followUpDate && <Badge tone="violet">Follow up {r.followUpDate}</Badge>}
                          </div>
                          <div className="mt-2">
                            <StatusControl jobId={r.jobId} applicationId={r.applicationId} status={r.status} applied={!!r.appliedAt || r.appliedDateUnknown} label={`Move ${r.title} to status`} onChanged={refresh} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </TabPanel>
          <TabPanel id="list" active={view}>
            <Section>
              <Table
                columns={[
                  { key: "role", label: "Role" },
                  { key: "company", label: "Company" },
                  { key: "location", label: "Location" },
                  { key: "status", label: "Status" },
                  { key: "channel", label: "Channel" },
                  { key: "applied", label: "Applied" },
                  { key: "follow", label: "Follow-up" },
                  { key: "interview", label: "Next interview" },
                ]}
                rows={filtered.map((r) => ({
                  __key: r.jobId,
                  role: (
                    <span>
                      <Link className="font-medium text-indigo-700 underline" href={`/jobs/${r.jobId}/application`}>
                        {r.title}
                      </Link>
                      {r.archived && (
                        <>
                          {" "}
                          <Badge>Archived</Badge>
                        </>
                      )}
                      {r.attempts > 1 && <span className="block text-xs text-slate-500">{r.attempts} attempts</span>}
                    </span>
                  ),
                  company: r.companyName ?? "—",
                  location: r.locationText ?? "—",
                  status: (
                    <div className="w-36">
                      <StatusControl jobId={r.jobId} applicationId={r.applicationId} status={r.status} applied={!!r.appliedAt || r.appliedDateUnknown} label={`Status for ${r.title}`} onChanged={refresh} />
                    </div>
                  ),
                  channel: r.channel ? (CHANNEL_LABEL[r.channel] ?? r.channel) : "—",
                  applied: r.appliedAt ? formatDate(r.appliedAt) : r.appliedDateUnknown ? "Date unknown" : "—",
                  follow: r.followUpDate ?? "—",
                  interview: r.nextInterview ? `${r.nextInterview.roundName}: ${formatInZone(r.nextInterview.scheduledAt, r.nextInterview.timezone)}` : "—",
                }))}
              />
            </Section>
          </TabPanel>
        </>
      )}
    </div>
  );
}
