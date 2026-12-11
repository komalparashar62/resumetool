import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { CalendarClock, Check, ChevronRight, Circle, Plus, Sparkles } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { getAIStatus } from "@/lib/ai/provider";
import { profileCompleteness, pendingApprovals } from "@/lib/services/profile";
import { getDueItems } from "@/lib/services/tracker";
import type { DueFollowUp } from "@/lib/services/tracker/due";
import { Avatar, ButtonLink, EmptyState, JobStatusBadge, Section, TaskStatusBadge } from "@/components/ui";
import { formatDate } from "@/lib/format";

function greeting(name: string) {
  const h = new Date().getHours();
  const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return `${part}, ${name.split(/\s+/)[0]}`;
}

export default async function HomePage() {
  const user = await requireUser();
  const db = getDb();
  const ai = getAIStatus(user.id);
  const completeness = profileCompleteness(user.id);
  const approvals = pendingApprovals(user.id);
  const due = getDueItems(user.id);

  const jobs = db
    .select({ id: schema.jobs.id, title: schema.jobs.title, status: schema.jobs.status, companyId: schema.jobs.companyId, updatedAt: schema.jobs.updatedAt })
    .from(schema.jobs)
    .where(eq(schema.jobs.userId, user.id))
    .orderBy(desc(schema.jobs.updatedAt))
    .limit(8)
    .all();
  const companyNames = new Map(
    db
      .select({ id: schema.companies.id, name: schema.companies.name })
      .from(schema.companies)
      .where(eq(schema.companies.userId, user.id))
      .all()
      .map((c) => [c.id, c.name]),
  );
  const runs = db.select().from(schema.runs).where(eq(schema.runs.userId, user.id)).orderBy(desc(schema.runs.createdAt)).limit(20).all();
  const latestRunByJob = new Map<string, (typeof runs)[number]>();
  for (const r of runs) if (!latestRunByJob.has(r.jobId)) latestRunByJob.set(r.jobId, r);
  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const nextActions = [...latestRunByJob.values()].filter((r) => r.nextAction && jobById.has(r.jobId)).slice(0, 5);
  const approvedExperience = db.select({ id: schema.experiences.id }).from(schema.experiences).where(and(eq(schema.experiences.userId, user.id), eq(schema.experiences.status, "approved"))).limit(1).all().length;
  const company = (companyId: string | null) => (companyId && companyNames.get(companyId)) || null;

  const checklist = [
    { done: ai.configured, label: "Connect an AI provider, or work by hand", href: "/settings?tab=providers" },
    { done: approvedExperience > 0, label: "Import your resume or add experience, then approve the facts", href: "/profile?tab=import" },
    { done: jobs.length > 0, label: "Add a job description", href: "/jobs/new" },
    { done: runs.length > 0, label: "Prepare your first application package", href: jobs[0] ? `/jobs/${jobs[0].id}` : "/jobs/new" },
  ];
  const doneCount = checklist.filter((c) => c.done).length;
  const allDone = doneCount === checklist.length;
  const interviews = due.upcomingInterviews;
  const followUps: (DueFollowUp & { overdue?: boolean })[] = [...due.overdueFollowUps.map((i) => ({ ...i, overdue: true })), ...due.dueFollowUps];
  const approvalTypes = Object.entries(approvals.byType).filter(([, n]) => n > 0);

  return (
    <>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[13px] text-slate-500">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="mt-0.5 text-[24px] font-semibold tracking-tight text-slate-900">{greeting(user.displayName)}</h1>
        </div>
        <ButtonLink href="/jobs/new" variant="primary">
          <Plus size={15} aria-hidden />
          Add a job
        </ButtonLink>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-6">
          {!allDone && (
            <Section title="Getting started" actions={<span className="tabular text-[13px] text-slate-500">{doneCount} of {checklist.length} done</span>}>
              <ol className="flex flex-col">
                {checklist.map((c) => (
                  <li key={c.label} className="flex items-center gap-3 py-1.5 text-[13px]">
                    {c.done ? (
                      <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-emerald-500 text-white">
                        <Check size={12} strokeWidth={3} aria-hidden />
                      </span>
                    ) : (
                      <Circle size={18} strokeWidth={1.5} className="text-slate-300" aria-hidden />
                    )}
                    <span className="sr-only">{c.done ? "Done:" : "To do:"}</span>
                    {c.done ? (
                      <span className="text-slate-400 line-through">{c.label}</span>
                    ) : (
                      <Link href={c.href} className="text-slate-900 hover:text-indigo-700 hover:underline">
                        {c.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ol>
            </Section>
          )}

          <section aria-labelledby="next-up">
            <h2 id="next-up" className="mb-2 text-[15px] font-semibold text-slate-900">
              Next up
            </h2>
            {nextActions.length === 0 && followUps.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-[13px] text-slate-500">Nothing waiting. Add a job or prepare an application and the next step for each will appear here.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {followUps.slice(0, 5).map((f) => (
                  <li key={f.applicationId}>
                    <Link href={`/jobs/${f.jobId}/application`} className="group flex items-center gap-3 px-4 py-3 hover:bg-slate-50">
                      <span aria-hidden className={f.overdue ? "grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-red-100 text-red-600" : "grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-600"}>
                        <CalendarClock size={16} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-slate-900">Follow up on {f.jobTitle}</p>
                        {f.companyName && <p className="truncate text-[13px] text-slate-500">{f.companyName}</p>}
                      </div>
                      <span className={f.overdue ? "tabular text-[12px] font-medium text-red-700" : "tabular text-[12px] text-slate-500"}>
                        {f.overdue ? "Overdue since " : "Due "}
                        {formatDate(f.followUpDate)}
                      </span>
                      <ChevronRight size={16} className="text-slate-300 group-hover:text-slate-500" aria-hidden />
                    </Link>
                  </li>
                ))}
                {nextActions.map((r) => {
                  const job = jobById.get(r.jobId)!;
                  return (
                    <li key={r.id}>
                      <Link href={`/jobs/${r.jobId}`} className="group flex items-start gap-3 px-4 py-3 hover:bg-slate-50">
                        <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-100 text-indigo-600">
                          <Sparkles size={16} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px]">
                            <span className="font-medium text-slate-900">{job.title || "Untitled job"}</span>
                            {company(job.companyId) && <span className="ml-1.5 text-slate-500">{company(job.companyId)}</span>}
                          </p>
                          <p className="mt-0.5 text-[13px] text-slate-600">{r.nextAction}</p>
                        </div>
                        {r.status !== "succeeded" && <TaskStatusBadge status={r.status} />}
                        <ChevronRight size={16} className="mt-0.5 text-slate-300 group-hover:text-slate-500" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="recent-jobs">
            <div className="mb-2 flex items-center justify-between">
              <h2 id="recent-jobs" className="text-[15px] font-semibold text-slate-900">
                Recent jobs
              </h2>
              <Link href="/jobs" className="text-[13px] text-slate-500 hover:text-slate-900">
                View all
              </Link>
            </div>
            {jobs.length === 0 ? (
              <EmptyState title="No jobs yet" description="Paste a job description or a link to see how well you fit and prepare an application." action={<ButtonLink href="/jobs/new" variant="primary">Add a job</ButtonLink>} />
            ) : (
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {jobs.map((j) => (
                  <li key={j.id}>
                    <Link href={`/jobs/${j.id}`} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-2.5 hover:bg-slate-50 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_110px_90px]">
                      <span className="flex min-w-0 items-center gap-3">
                        <Avatar name={company(j.companyId)} size={28} />
                        <span className="truncate text-[13px] font-medium text-slate-900">{j.title || "Untitled job"}</span>
                      </span>
                      <span className="hidden truncate text-[13px] text-slate-500 sm:block">{company(j.companyId) ?? "Company unknown"}</span>
                      <span>
                        <JobStatusBadge status={j.status} />
                      </span>
                      <span className="tabular hidden text-right text-[12px] text-slate-400 sm:block">{formatDate(j.updatedAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-6">
          <section aria-labelledby="profile-h" className="rounded-lg border border-indigo-100 bg-indigo-50/60 p-4">
            <div className="flex items-baseline justify-between">
              <h2 id="profile-h" className="text-[13px] font-medium text-slate-900">
                Career profile
              </h2>
              <span className="tabular text-[13px] font-semibold text-indigo-700">{completeness.percent}%</span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-100" role="progressbar" aria-valuenow={completeness.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completeness">
              <div className="h-full rounded-full bg-indigo-600" style={{ width: `${completeness.percent}%` }} />
            </div>
            {completeness.missing.length > 0 && (
              <>
                <p className="mt-3 text-[12px] text-slate-500">Still missing</p>
                <ul className="mt-1 flex flex-col gap-1 text-[13px] text-slate-700">
                  {completeness.missing.slice(0, 5).map((m) => (
                    <li key={m} className="flex gap-2">
                      <Circle size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-indigo-300" aria-hidden />
                      {m}
                    </li>
                  ))}
                </ul>
              </>
            )}
            <Link href="/profile" className="mt-3 inline-block text-[13px] font-medium text-indigo-700 hover:underline">
              Open profile
            </Link>
          </section>

          <section aria-labelledby="approvals-h" className={approvals.count ? "rounded-lg border border-amber-200 bg-amber-50/60 p-4" : "rounded-lg border border-slate-200 p-4"}>
            <h2 id="approvals-h" className="text-[13px] font-medium text-slate-900">
              Waiting for your approval
            </h2>
            {approvals.count === 0 ? (
              <p className="mt-1 text-[13px] text-slate-500">Nothing to review.</p>
            ) : (
              <>
                <p className="mt-1 text-[13px] text-slate-600">
                  <span className="tabular font-semibold text-slate-900">{approvals.count}</span> draft item{approvals.count === 1 ? "" : "s"}. AI only uses facts you approve.
                </p>
                {approvalTypes.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {approvalTypes.map(([k, n]) => (
                      <li key={k} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[12px] text-slate-600">
                        <span className="tabular font-medium text-slate-800">{n}</span> {k}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3">
                  <ButtonLink href="/profile?tab=import">Review drafts</ButtonLink>
                </div>
              </>
            )}
          </section>

          <section aria-labelledby="interviews-h" className={interviews.length ? "rounded-lg border border-rose-200 bg-rose-50/50 p-4" : "rounded-lg border border-slate-200 p-4"}>
            <h2 id="interviews-h" className="text-[13px] font-medium text-slate-900">
              Upcoming interviews
            </h2>
            {interviews.length === 0 ? (
              <p className="mt-1 text-[13px] text-slate-500">None scheduled.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-3">
                {interviews.slice(0, 5).map((i) => (
                  <li key={i.id} className="text-[13px]">
                    <Link href={`/jobs/${i.jobId}/application`} className="font-medium text-slate-900 hover:underline">
                      {i.roundName}
                    </Link>
                    <p className="text-slate-500">
                      {i.jobTitle}
                      {i.companyName ? `, ${i.companyName}` : ""}
                    </p>
                    <p className="tabular text-[12px] text-slate-500">
                      {formatDate(i.scheduledAt, true)}
                      {i.timezone ? ` (${i.timezone})` : ""}
                    </p>
                    <a className="text-[12px] text-indigo-700 hover:underline" href={i.icsUrl}>
                      Add to calendar
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
