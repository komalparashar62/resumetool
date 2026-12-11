import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { getAIStatus } from "@/lib/ai/provider";
import { profileCompleteness, pendingApprovals } from "@/lib/services/profile";
import { getDueItems } from "@/lib/services/tracker";
import type { DueFollowUp } from "@/lib/services/tracker/due";
import { ButtonLink, EmptyState, JobStatusBadge, PageHeader, Section, TaskStatusBadge } from "@/components/ui";
import { formatDate } from "@/lib/format";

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
  const jobTitle = new Map(jobs.map((j) => [j.id, j.title]));
  const nextActions = [...latestRunByJob.values()].filter((r) => r.nextAction && jobTitle.has(r.jobId)).slice(0, 5);
  const approvedExperience = db.select({ id: schema.experiences.id }).from(schema.experiences).where(and(eq(schema.experiences.userId, user.id), eq(schema.experiences.status, "approved"))).limit(1).all().length;

  const checklist = [
    { done: ai.configured, label: "Connect an AI provider (or work manually)", href: "/settings?tab=providers" },
    { done: approvedExperience > 0, label: "Import your resume or add experience, then approve facts", href: "/profile?tab=import" },
    { done: jobs.length > 0, label: "Add a job description", href: "/jobs/new" },
    { done: runs.length > 0, label: "Prepare your first application package", href: jobs[0] ? `/jobs/${jobs[0].id}` : "/jobs/new" },
  ];
  const allDone = checklist.every((c) => c.done);
  const interviews = due.upcomingInterviews;
  const followUps: (DueFollowUp & { overdue?: boolean })[] = [...due.overdueFollowUps.map((i) => ({ ...i, overdue: true })), ...due.dueFollowUps];

  return (
    <>
      <PageHeader
        title={`Welcome, ${user.displayName}`}
        description="Your job search at a glance."
        actions={
          <ButtonLink href="/jobs/new" variant="primary">
            Add a job
          </ButtonLink>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          {!allDone && (
            <Section title="Getting started">
              <ol className="flex flex-col gap-2">
                {checklist.map((c) => (
                  <li key={c.label} className="flex items-center gap-2 text-sm">
                    <span aria-hidden className={c.done ? "text-green-700" : "text-slate-400"}>
                      {c.done ? "✓" : "○"}
                    </span>
                    <span className="sr-only">{c.done ? "Done:" : "To do:"}</span>
                    {c.done ? (
                      <span className="text-slate-500 line-through">{c.label}</span>
                    ) : (
                      <Link href={c.href} className="text-blue-700 underline">
                        {c.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ol>
            </Section>
          )}
          <Section title="Next actions">
            {nextActions.length === 0 && followUps.length === 0 ? (
              <p className="text-sm text-slate-500">Nothing waiting. Add a job or prepare an application to get suggestions here.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-slate-100">
                {followUps.slice(0, 5).map((f) => (
                  <li key={f.applicationId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/jobs/${f.jobId}/application`} className="text-blue-700 underline">
                      Follow up: {f.jobTitle}
                      {f.companyName ? ` — ${f.companyName}` : ""}
                    </Link>
                    <span className={f.overdue ? "text-xs font-medium text-red-700" : "text-xs text-slate-500"}>
                      {f.overdue ? "Overdue · " : "Due · "}
                      {formatDate(f.followUpDate)}
                    </span>
                  </li>
                ))}
                {nextActions.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
                    <div>
                      <Link href={`/jobs/${r.jobId}`} className="font-medium text-blue-700 underline">
                        {jobTitle.get(r.jobId)}
                      </Link>
                      <p className="text-slate-700">{r.nextAction}</p>
                    </div>
                    <TaskStatusBadge status={r.status} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section
            title="Recent jobs"
            actions={
              <Link href="/jobs" className="text-sm text-blue-700 underline">
                All jobs
              </Link>
            }
          >
            {jobs.length === 0 ? (
              <EmptyState title="No jobs yet" description="Paste a job description or a job link to analyse your fit and prepare an application." action={<ButtonLink href="/jobs/new" variant="primary">Add a job</ButtonLink>} />
            ) : (
              <ul className="flex flex-col divide-y divide-slate-100">
                {jobs.map((j) => (
                  <li key={j.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div className="min-w-0">
                      <Link href={`/jobs/${j.id}`} className="font-medium text-slate-900 hover:underline">
                        {j.title || "Untitled job"}
                      </Link>
                      <span className="text-slate-500"> · {(j.companyId && companyNames.get(j.companyId)) || "Company unknown"}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {latestRunByJob.get(j.id) && <TaskStatusBadge status={latestRunByJob.get(j.id)!.status} />}
                      <JobStatusBadge status={j.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div className="flex flex-col gap-4">
          <Section title="Career profile">
            <p className="text-sm text-slate-700">
              <span className="text-2xl font-semibold text-slate-900">{completeness.percent}%</span> complete
            </p>
            <div className="mt-2 h-2 w-full rounded bg-slate-100" role="progressbar" aria-valuenow={completeness.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Profile completeness">
              <div className="h-2 rounded bg-blue-600" style={{ width: `${completeness.percent}%` }} />
            </div>
            {completeness.missing.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-xs text-slate-600">
                {completeness.missing.slice(0, 5).map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            )}
            <div className="mt-3">
              <ButtonLink href="/profile">Open profile</ButtonLink>
            </div>
          </Section>
          <Section title="Waiting for your approval">
            {approvals.count === 0 ? (
              <p className="text-sm text-slate-500">Nothing to review.</p>
            ) : (
              <>
                <p className="text-sm text-slate-700">
                  {approvals.count} draft item{approvals.count === 1 ? "" : "s"} must be approved before AI can use them.
                </p>
                <ul className="mt-1 text-xs text-slate-600">
                  {Object.entries(approvals.byType)
                    .filter(([, n]) => n > 0)
                    .map(([k, n]) => (
                      <li key={k}>
                        {k}: {n}
                      </li>
                    ))}
                </ul>
                <div className="mt-2">
                  <ButtonLink href="/profile?tab=evidence">Review drafts</ButtonLink>
                </div>
              </>
            )}
          </Section>
          <Section title="Upcoming interviews">
            {interviews.length === 0 ? (
              <p className="text-sm text-slate-500">No interviews scheduled.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {interviews.slice(0, 5).map((i) => (
                  <li key={i.id}>
                    <Link href={`/jobs/${i.jobId}/application`} className="text-blue-700 underline">
                      {i.roundName} · {i.jobTitle}
                      {i.companyName ? ` — ${i.companyName}` : ""}
                    </Link>
                    <span className="block text-xs text-slate-500">
                      {formatDate(i.scheduledAt, true)}
                      {i.timezone ? ` (${i.timezone})` : ""} ·{" "}
                      <a className="underline" href={i.icsUrl}>
                        Add to calendar (.ics)
                      </a>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
