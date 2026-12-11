"use client";
import Link from "next/link";
import { useApi } from "@/lib/client/api";
import { Badge, EmptyState, ErrorState, LoadingState, Table, TaskStatusBadge, formatDate } from "@/components/ui";

interface CompanyRow {
  id: string;
  name: string;
  domain: string | null;
  entityConfirmed: boolean;
  versionCount: number;
  latest: { id: string; version: number; status: string; createdAt: string; findingCount: number } | null;
  jobs: { id: string; title: string }[];
}

export function CompaniesList() {
  const { data, error, isLoading, mutate } = useApi<{ companies: CompanyRow[] }>("/api/companies");
  if (isLoading && !data) return <LoadingState label="Loading saved research…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  const rows = data?.companies ?? [];
  if (!rows.length) return <EmptyState title="No saved company research yet" description="Research runs from a job's Company tab (or automatically with Prepare application). Saved companies appear here." />;
  return (
    <Table
      columns={[
        { key: "company", label: "Company" },
        { key: "status", label: "Latest research" },
        { key: "date", label: "Researched" },
        { key: "jobs", label: "Jobs" },
      ]}
      rows={rows.map((c) => ({
        __key: c.id,
        company: (
          <div>
            <Link href={`/companies/${c.id}`} className="font-medium text-indigo-700 underline">
              {c.name}
            </Link>
            <div className="mt-0.5 flex flex-wrap gap-1 text-xs text-slate-500">
              {c.domain ?? "domain not set"} {c.entityConfirmed ? <Badge tone="green">Confirmed</Badge> : <Badge tone="amber">Not confirmed</Badge>}
            </div>
          </div>
        ),
        status: c.latest ? (
          <span className="flex flex-wrap items-center gap-1">
            <TaskStatusBadge status={c.latest.status} /> <span className="text-xs text-slate-500">v{c.latest.version} · {c.latest.findingCount} findings · {c.versionCount} snapshot(s)</span>
          </span>
        ) : (
          <span className="text-slate-500">Not researched</span>
        ),
        date: c.latest ? formatDate(c.latest.createdAt, true) : "—",
        jobs: c.jobs.length ? (
          <ul>
            {c.jobs.map((j) => (
              <li key={j.id}>
                <Link className="text-indigo-700 underline" href={`/jobs/${j.id}/company`}>
                  {j.title}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <span className="text-slate-500">—</span>
        ),
      }))}
    />
  );
}
