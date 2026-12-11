"use client";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { CalendarClock, LayoutGrid, List, Search, SlidersHorizontal } from "lucide-react";
import { useApi } from "@/lib/client/api";
import { Badge, Button, ButtonLink, Checkbox, EmptyState, ErrorState, Field, Input, JOB_STATUSES, JOB_STATUS_LABEL, JobStatusBadge, LoadingState, Notice, PageHeader, Section, Select, TabPanel, Table, cx, formatDate } from "@/components/ui";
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

/** Twelve statuses folded into five stages, so the whole board fits on screen. Cards still show their exact status. */
const STAGES: { id: string; label: string; statuses: string[]; dot: string; top: string }[] = [
  { id: "to_apply", label: "To apply", statuses: ["saved", "analysed", "preparing", "ready"], dot: "bg-sky-500", top: "border-t-sky-400" },
  { id: "applied", label: "Applied", statuses: ["applied", "screening"], dot: "bg-violet-500", top: "border-t-violet-400" },
  { id: "interviewing", label: "Interviewing", statuses: ["interviewing"], dot: "bg-amber-500", top: "border-t-amber-400" },
  { id: "offer", label: "Offer", statuses: ["offer", "accepted"], dot: "bg-emerald-500", top: "border-t-emerald-400" },
  { id: "closed", label: "Closed", statuses: ["rejected", "withdrawn", "closed"], dot: "bg-slate-400", top: "border-t-slate-300" },
];

const VIEWS = [
  { id: "kanban", label: "Board", icon: LayoutGrid },
  { id: "list", label: "List", icon: List },
];

function ViewSwitch({ view, onChange }: { view: string; onChange: (v: string) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div role="tablist" aria-label="Pipeline view" className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
      {VIEWS.map((v, i) => {
        const Icon = v.icon;
        const on = view === v.id;
        return (
          <button
            key={v.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            type="button"
            id={`tab-${v.id}`}
            aria-selected={on}
            aria-controls={`panel-${v.id}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(v.id)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const n = (i + 1) % VIEWS.length;
              onChange(VIEWS[n].id);
              refs.current[n]?.focus();
            }}
            className={cx("inline-flex h-7 items-center gap-1.5 rounded px-2.5 text-[13px]", on ? "bg-white font-medium text-slate-900 shadow-[0_0_0_1px_var(--color-slate-200)]" : "text-slate-500 hover:text-slate-900")}
          >
            <Icon size={14} aria-hidden />
            {v.label}
          </button>
        );
      })}
    </div>
  );
}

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
  const [moreOpen, setMoreOpen] = useState(false);
  const moreCount = [company, location, channel, from, to].filter(Boolean).length + (showArchived ? 1 : 0);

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
  const dueRows = [
    ...(due.data?.overdueFollowUps ?? []).map((f) => ({ key: `o${f.applicationId}`, href: `/jobs/${f.jobId}/application`, title: `Follow up on ${f.jobTitle}`, sub: f.companyName as string | null, when: `Overdue by ${f.daysOverdue} day${f.daysOverdue === 1 ? "" : "s"}`, urgent: true })),
    ...(due.data?.dueFollowUps ?? []).map((f) => ({ key: `d${f.applicationId}`, href: `/jobs/${f.jobId}/application`, title: `Follow up on ${f.jobTitle}`, sub: f.companyName as string | null, when: `Due ${formatDate(f.followUpDate)}`, urgent: false })),
    ...(due.data?.upcomingInterviews ?? []).map((i) => ({ key: `i${i.id}`, href: `/jobs/${i.jobId}/application`, title: i.roundName as string, sub: (i.companyName ?? i.jobTitle) as string | null, when: formatInZone(i.scheduledAt, i.timezone), urgent: false })),
  ];

  return (
    <div>
      <PageHeader title="Applications" description="Every saved job, from first look to outcome. Status changes are logged with timestamps, and nothing is ever sent for you." />
      <TrackerNav />
      {dueRows.length > 0 && (
        <section aria-labelledby="due-h" className="mb-6">
          <h2 id="due-h" className="mb-2 text-[15px] font-semibold text-slate-900">
            Due soon
          </h2>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {dueRows.map((d) => (
              <li key={d.key}>
                <Link href={d.href} className="flex items-center gap-3 px-4 py-2.5 hover:bg-slate-50">
                  <CalendarClock size={16} aria-hidden className={d.urgent ? "text-red-500" : "text-slate-400"} />
                  <span className="min-w-0 flex-1 truncate text-[13px]">
                    <span className="font-medium text-slate-900">{d.title}</span>
                    {d.sub && <span className="ml-1.5 text-slate-500">{d.sub}</span>}
                  </span>
                  <span className={cx("tabular shrink-0 text-[12px]", d.urgent ? "font-medium text-red-700" : "text-slate-500")}>{d.when}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {activeDups.length > 0 && (
        <Section title="Possible duplicates to review" info="Shown for review only. Nothing is merged or deleted automatically; open each job to decide." className="mb-6">
          <ul className="space-y-3">
            {activeDups.map((g) => (
              <li key={`${g.reason}-${g.key}`}>
                <p className="text-[12px] text-slate-500">{REASON_LABEL[g.reason]}</p>
                <ul className="mt-1 flex flex-col gap-1 text-[13px]">
                  {g.jobs.map((j) => (
                    <li key={j.id} className="flex flex-wrap items-center gap-2">
                      <Link className="font-medium text-slate-900 hover:text-indigo-700 hover:underline" href={`/jobs/${j.id}`}>
                        {j.title}
                      </Link>
                      {j.companyName && <span className="text-slate-500">{j.companyName}</span>}
                      <JobStatusBadge status={j.status} />
                      <span className="tabular text-[12px] text-slate-400">Saved {formatDate(j.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {dups.error && <ErrorState title="Could not load duplicate review" error={dups.error} onRetry={() => dups.mutate()} />}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input aria-label="Search role or company" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search role or company" className="pl-8" />
        </div>
        <div className="min-w-0 flex-1 sm:w-36 sm:flex-none">
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "", label: "All statuses" }, ...JOB_STATUSES.map((s) => ({ value: s, label: JOB_STATUS_LABEL[s] }))]} />
        </div>
        <div className="min-w-0 flex-1 sm:w-48 sm:flex-none">
          <Select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} options={SORTS} />
        </div>
        <Button variant={moreCount ? "secondary" : "ghost"} onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} aria-controls="more-filters">
          <SlidersHorizontal size={14} aria-hidden />
          More filters
          {moreCount > 0 && <span className="tabular rounded bg-indigo-600 px-1.5 text-[11px] font-medium text-white">{moreCount}</span>}
        </Button>
        <div className="ml-auto flex items-center gap-3">
          <p className="tabular text-[12px] text-slate-500" aria-live="polite">
            {filtered.length} of {rows.data?.rows.length ?? 0} jobs
          </p>
          <ViewSwitch view={view} onChange={setView} />
        </div>
      </div>
      {moreOpen && (
        <div id="more-filters" className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Company">{(id) => <Select id={id} value={company} onChange={(e) => setCompany(e.target.value)} options={[{ value: "", label: "All companies" }, ...companies.map((c) => ({ value: c, label: c }))]} />}</Field>
            <Field label="Location contains">{(id) => <Input id={id} value={location} onChange={(e) => setLocation(e.target.value)} />}</Field>
            <Field label="Channel">
              {(id) => <Select id={id} value={channel} onChange={(e) => setChannel(e.target.value)} options={[{ value: "", label: "All channels" }, ...CHANNELS.map((c) => ({ value: c.value, label: c.label })), { value: "__unknown", label: "Not recorded" }]} />}
            </Field>
            <Field label="Applied from">{(id) => <Input id={id} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
            <Field label="Applied to">{(id) => <Input id={id} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <Checkbox label="Show archived" checked={showArchived} onChange={setShowArchived} />
            {moreCount > 0 && (
              <Button
                variant="ghost"
                onClick={() => {
                  setCompany("");
                  setLocation("");
                  setChannel("");
                  setFrom("");
                  setTo("");
                  setShowArchived(false);
                }}
              >
                Clear these filters
              </Button>
            )}
          </div>
        </div>
      )}

      {rows.isLoading && <LoadingState label="Loading pipeline…" />}
      {rows.error && <ErrorState error={rows.error} onRetry={() => rows.mutate()} />}
      {rows.data && rows.data.rows.length === 0 && (
        <EmptyState title="No saved jobs yet" description="Add a job and it appears here as Saved, then moves along as you work on it." action={<ButtonLink href="/jobs/new" variant="primary">Add a job</ButtonLink>} />
      )}
      {rows.data && rows.data.rows.length > 0 && filtered.length === 0 && <Notice tone="neutral">No jobs match these filters.</Notice>}
      {rows.data && filtered.length > 0 && (
        <>
          <TabPanel id="kanban" active={view}>
            <div className="-mx-1 overflow-x-auto px-1 pb-2">
              <div className="grid min-w-[900px] grid-cols-5 gap-3">
                {STAGES.map((stage) => {
                  const col = filtered.filter((r) => stage.statuses.includes(r.status));
                  return (
                    <section key={stage.id} aria-labelledby={`col-${stage.id}`} className={cx("flex min-w-0 flex-col rounded-lg border-t-2 bg-slate-50 p-1.5", stage.top)}>
                      <h2 id={`col-${stage.id}`} className="flex items-center gap-2 px-1.5 pb-2 pt-1 text-[13px] font-medium text-slate-700">
                        <span aria-hidden className={cx("h-2 w-2 rounded-full", stage.dot)} />
                        {stage.label}
                        <span className="tabular text-[12px] font-normal text-slate-400">{col.length}</span>
                      </h2>
                      {col.length === 0 ? (
                        <p className="rounded-md border border-dashed border-slate-200 px-2 py-4 text-center text-[12px] text-slate-400">Nothing here</p>
                      ) : (
                        <ul className="flex flex-col gap-1.5">
                          {col.map((r) => (
                            <li key={r.jobId} className="rounded-md border border-slate-200 bg-white p-2.5 shadow-[0_1px_0_rgba(0,0,0,0.02)]">
                              <Link href={`/jobs/${r.jobId}/application`} className="block text-[13px] font-medium leading-snug text-slate-900 hover:text-indigo-700">
                                {r.title}
                              </Link>
                              <p className="mt-0.5 truncate text-[12px] text-slate-500">{r.companyName ?? "Company unknown"}</p>
                              {(r.archived || r.attempts > 1 || r.nextInterview || r.followUpDate) && (
                                <ul className="mt-1.5 flex flex-col gap-0.5 text-[12px] text-slate-600">
                                  {r.nextInterview && <li className="tabular">Interview {formatDate(r.nextInterview.scheduledAt)}</li>}
                                  {r.followUpDate && <li className="tabular">Follow up {formatDate(r.followUpDate)}</li>}
                                  {r.attempts > 1 && <li className="tabular">{r.attempts} attempts</li>}
                                  {r.archived && <li className="text-slate-400">Archived</li>}
                                </ul>
                              )}
                              <div className="mt-2">
                                <StatusControl jobId={r.jobId} applicationId={r.applicationId} status={r.status} applied={!!r.appliedAt || r.appliedDateUnknown} label={`Move ${r.title} to status`} onChanged={refresh} />
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
              </div>
            </div>
          </TabPanel>
          <TabPanel id="list" active={view}>
            <div className="overflow-hidden rounded-lg border border-slate-200">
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
                      <Link className="font-medium text-slate-900 hover:text-indigo-700 hover:underline" href={`/jobs/${r.jobId}/application`}>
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
            </div>
          </TabPanel>
        </>
      )}
    </div>
  );
}
