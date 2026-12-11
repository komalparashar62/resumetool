"use client";
import React, { useState } from "react";
import Link from "next/link";
import { Badge, ButtonLink, Checkbox, EmptyState, ErrorState, Field, Input, JOB_STATUSES, JOB_STATUS_LABEL, JobStatusBadge, LoadingState, PageHeader, Select, StaleBadge, Table, TaskStatusBadge, formatDate } from "@/components/ui";
import { useApi } from "@/lib/client/api";
import { pct } from "./shared";

interface JobRow {
  id: string;
  title: string;
  companyName: string | null;
  locationText: string | null;
  locationConfirmed: boolean;
  status: string;
  analysisStatus: string;
  resumeStatus: string;
  researchStatus: string;
  prepStatus: string;
  archived: boolean;
  duplicateDecision: string | null;
  updatedAt: string;
  analysis: { version: number; fitScore: number | null; assessmentCoverage: number | null; keywordCoverage: number | null; recommendation: string | null; stale: boolean } | null;
}

export function JobsList() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [archived, setArchived] = useState(false);
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (status) params.set("status", status);
  if (archived) params.set("archived", "1");
  const { data, error, isLoading, mutate } = useApi<{ jobs: JobRow[] }>(`/api/jobs?${params.toString()}`, { keepPreviousData: true });
  const filtered = !!(q.trim() || status || archived);

  return (
    <div>
      <PageHeader
        title="Jobs"
        description="Saved jobs with separate job fit, assessment coverage and per-task status. Scores are decision aids, not hiring predictions."
        actions={
          <ButtonLink href="/jobs/new" variant="primary">
            Add job
          </ButtonLink>
        }
      />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Search" className="w-64">
          {(id) => <Input id={id} type="search" placeholder="Title, company or location" value={q} onChange={(e) => setQ(e.target.value)} />}
        </Field>
        <Field label="Status" className="w-48">
          {(id) => <Select id={id} value={status} onChange={(e) => setStatus(e.target.value)} options={[{ value: "", label: "All statuses" }, ...JOB_STATUSES.map((s) => ({ value: s, label: JOB_STATUS_LABEL[s] }))]} />}
        </Field>
        <div className="pb-1.5">
          <Checkbox label="Show archived" checked={archived} onChange={setArchived} />
        </div>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => mutate()} title="Could not load jobs" />
      ) : isLoading && !data ? (
        <LoadingState label="Loading jobs…" />
      ) : !data?.jobs.length ? (
        filtered ? (
          <EmptyState title="No jobs match these filters" description="Change the search or status filter, or show archived jobs." />
        ) : (
          <EmptyState
            title="No jobs saved yet"
            description="Paste a job description or a public job URL to extract requirements, match them against your approved evidence and see your fit."
            action={
              <ButtonLink href="/jobs/new" variant="primary">
                Add your first job
              </ButtonLink>
            }
          />
        )
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white">
          <Table
            columns={[
              { key: "job", label: "Job" },
              { key: "location", label: "Location" },
              { key: "status", label: "Status" },
              { key: "fit", label: "Job fit" },
              { key: "coverage", label: "Assessment coverage" },
              { key: "tasks", label: "Tasks" },
              { key: "updated", label: "Updated" },
            ]}
            rows={data.jobs.map((j) => ({
              __key: j.id,
              job: (
                <div>
                  <Link href={`/jobs/${j.id}`} className="font-medium text-indigo-700 hover:underline">
                    {j.title}
                  </Link>
                  <div className="text-xs text-slate-600">{j.companyName ?? "Company unknown"}</div>
                  <div className="mt-0.5 flex flex-wrap gap-1">
                    {j.archived && <Badge>Archived</Badge>}
                    {j.duplicateDecision === "merged" && <Badge>Merged duplicate</Badge>}
                  </div>
                </div>
              ),
              location: (
                <div className="text-sm">
                  {j.locationText ?? <span className="text-slate-400">Not stated</span>}
                  {!j.locationConfirmed && <div className="text-xs text-amber-700">Not confirmed</div>}
                </div>
              ),
              status: <JobStatusBadge status={j.status} />,
              fit: j.analysis ? (
                <div>
                  <span className="font-medium">{j.analysis.fitScore === null ? "Not enough evidence" : pct(j.analysis.fitScore)}</span>
                  {j.analysis.recommendation && <div className="text-xs text-slate-600">{j.analysis.recommendation}</div>}
                  <StaleBadge stale={j.analysis.stale} />
                </div>
              ) : (
                <span className="text-slate-500">Not analysed</span>
              ),
              coverage: j.analysis ? (
                <div>
                  {pct(j.analysis.assessmentCoverage)}
                  <div className="text-xs text-slate-500">Keywords: {j.analysis.keywordCoverage === null ? "no resume" : pct(j.analysis.keywordCoverage)}</div>
                </div>
              ) : (
                <span className="text-slate-500">—</span>
              ),
              tasks: (
                <dl className="grid grid-cols-[max-content_auto] gap-x-2 gap-y-0.5 text-xs">
                  <dt className="text-slate-500">Analysis</dt>
                  <dd>
                    <TaskStatusBadge status={j.analysisStatus} />
                  </dd>
                  <dt className="text-slate-500">Resume</dt>
                  <dd>
                    <TaskStatusBadge status={j.resumeStatus} />
                  </dd>
                  <dt className="text-slate-500">Research</dt>
                  <dd>
                    <TaskStatusBadge status={j.researchStatus} />
                  </dd>
                  <dt className="text-slate-500">Prep</dt>
                  <dd>
                    <TaskStatusBadge status={j.prepStatus} />
                  </dd>
                </dl>
              ),
              updated: <span className="text-xs text-slate-600">{formatDate(j.updatedAt)}</span>,
            }))}
          />
        </div>
      )}
    </div>
  );
}
