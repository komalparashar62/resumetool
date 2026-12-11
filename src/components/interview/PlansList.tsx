"use client";
import Link from "next/link";
import { useApi } from "@/lib/client/api";
import { EmptyState, ErrorState, JobStatusBadge, LoadingState, StaleBadge, Table, TaskStatusBadge, formatDate } from "@/components/ui";

interface PlanRow {
  planId: string;
  version: number;
  job: { id: string; title: string; companyName: string | null; status: string };
  interviewDate: string | null;
  tasksTotal: number;
  tasksCompleted: number;
  completionPercent: number | null;
  questionCount: number;
  stale: boolean;
  status: string;
  updatedAt: string;
}

export function PlansList() {
  const { data, error, isLoading, mutate } = useApi<{ plans: PlanRow[] }>("/api/interview-plans");
  if (isLoading && !data) return <LoadingState label="Loading preparation plans…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  const rows = data?.plans ?? [];
  if (!rows.length) return <EmptyState title="No preparation plans yet" description="Open a job's Interview Prep tab to generate a plan." />;
  return (
    <Table
      columns={[
        { key: "job", label: "Job" },
        { key: "date", label: "Next interview" },
        { key: "progress", label: "Completion" },
        { key: "plan", label: "Plan" },
      ]}
      rows={rows.map((p) => ({
        __key: p.planId,
        job: (
          <div>
            <Link className="font-medium text-indigo-700 underline" href={`/jobs/${p.job.id}/interview`}>
              {p.job.title}
            </Link>
            <div className="text-xs text-slate-500">
              {p.job.companyName ?? "Company unknown"} <JobStatusBadge status={p.job.status} />
            </div>
          </div>
        ),
        date: p.interviewDate ? formatDate(p.interviewDate) : <span className="text-slate-500">Date unknown</span>,
        progress:
          p.completionPercent == null ? (
            <span className="text-slate-500">No tasks</span>
          ) : (
            <div className="min-w-[8rem]">
              <div className="h-2 rounded bg-slate-200" aria-hidden>
                <div className="h-2 rounded bg-indigo-600" style={{ width: `${p.completionPercent}%` }} />
              </div>
              <span className="text-xs text-slate-600">
                {p.tasksCompleted}/{p.tasksTotal} tasks ({p.completionPercent}%)
              </span>
            </div>
          ),
        plan: (
          <span className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
            v{p.version} · {p.questionCount} questions <TaskStatusBadge status={p.status} /> <StaleBadge stale={p.stale} />
          </span>
        ),
      }))}
    />
  );
}
