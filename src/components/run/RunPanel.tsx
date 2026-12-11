"use client";
import { useState } from "react";
import Link from "next/link";
import { mutate as globalMutate } from "swr";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Button, ErrorState, LoadingState, Notice, Section, TaskStatusBadge, formatDate, toast } from "@/components/ui";

interface RunStep {
  key: string;
  label: string;
  status: string;
  error?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  outputRef?: Record<string, string> | null;
}
interface Run {
  id: string;
  jobId: string;
  status: string;
  steps: RunStep[];
  nextAction: string | null;
  cancelRequested: boolean;
  createdAt: string;
  updatedAt: string;
}

const STEP_LINK: Record<string, string> = {
  tracker: "application",
  extract: "analysis",
  match: "analysis",
  research: "company",
  resume: "resume",
  claim_review: "resume",
  recruiter_review: "resume",
  interview_prep: "interview",
};

export const runKey = (jobId: string) => `/api/jobs/${jobId}/runs`;

/** Start the one-click "Prepare application" run from anywhere and refresh any RunPanel for that job. */
export async function startPrepare(jobId: string): Promise<Run> {
  const key = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const r = await api<{ run: Run }>(`/api/jobs/${jobId}/prepare`, { body: { idempotencyKey: key } });
  await globalMutate(runKey(jobId));
  return r.run;
}

/**
 * Shows the latest "Prepare application" run for a job: per-step status, errors, links to each result,
 * cancel / retry controls and the suggested next action. Polls while the run is in progress.
 */
export function RunPanel({ jobId }: { jobId: string }) {
  const { data, error, isLoading, mutate } = useApi<{ run: Run | null }>(runKey(jobId), {
    refreshInterval: (d) => (d?.run && (d.run.status === "running" || d.run.status === "queued") ? 2000 : 0),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const run = data?.run ?? null;
  const active = run && (run.status === "running" || run.status === "queued");

  async function act(kind: "start" | "cancel" | "retry", steps?: string[]) {
    setBusy(kind + (steps?.join(",") ?? ""));
    try {
      if (kind === "start") await startPrepare(jobId);
      else if (kind === "cancel") await api(`/api/runs/${run!.id}/cancel`, { body: {} });
      else await api(`/api/runs/${run!.id}/retry`, { body: { steps: steps ?? null } });
      await mutate();
      // Other panels (analysis, resume, tracker…) may show new data once steps finish.
      void globalMutate((k) => typeof k === "string" && k.startsWith(`/api/jobs/${jobId}`));
      if (kind === "start") toast("Preparing your application package…", "neutral");
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  }

  if (isLoading) return <LoadingState label="Loading preparation status…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} title="Could not load preparation status" />;

  if (!run) {
    return (
      <Section
        title="Prepare application"
        description="One click runs requirement extraction, matching, a tailored resume draft with claim and recruiter reviews, company research and interview prep. Nothing is approved, submitted or sent for you."
      >
        <Button variant="primary" loading={busy === "start"} onClick={() => act("start")}>
          Prepare application
        </Button>
      </Section>
    );
  }

  const failed = run.steps.filter((s) => s.status === "failed" || s.status === "cancelled");
  return (
    <Section
      title="Application package"
      description={`Started ${formatDate(run.createdAt, true)}`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <TaskStatusBadge status={run.status} />
          {active ? (
            <Button loading={busy === "cancel"} onClick={() => act("cancel")} disabled={run.cancelRequested}>
              {run.cancelRequested ? "Cancelling…" : "Cancel"}
            </Button>
          ) : (
            <>
              {failed.length > 0 && (
                <Button loading={busy === "retry"} onClick={() => act("retry")}>
                  Retry failed steps
                </Button>
              )}
              <Button variant="primary" loading={busy === "start"} onClick={() => act("start")}>
                Prepare again
              </Button>
            </>
          )}
        </div>
      }
    >
      <ol className="divide-y divide-slate-100" aria-label="Preparation steps">
        {run.steps.map((s) => (
          <li key={s.key} className="flex flex-wrap items-start justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-800">{s.label}</p>
              {s.error && <p className={s.status === "failed" ? "text-xs text-red-700" : "text-xs text-slate-500"}>{s.error}</p>}
            </div>
            <div className="flex items-center gap-2">
              <TaskStatusBadge status={s.status} />
              {s.status === "succeeded" && (
                <Link className="text-xs font-medium text-blue-700 underline" href={`/jobs/${jobId}/${STEP_LINK[s.key] ?? ""}`}>
                  Open
                </Link>
              )}
              {!active && (s.status === "failed" || s.status === "cancelled") && (
                <Button className="px-2 py-0.5 text-xs" loading={busy === `retry${s.key}`} onClick={() => act("retry", [s.key])}>
                  Retry
                </Button>
              )}
            </div>
          </li>
        ))}
      </ol>
      {run.nextAction && (
        <div className="mt-3">
          <Notice tone={run.status === "succeeded" ? "green" : "amber"} title="Next step">
            {run.nextAction}
          </Notice>
        </div>
      )}
      {run.status === "partial" && (
        <p className="mt-2 text-xs text-slate-500">Steps that succeeded are saved. Retrying only re-runs the failed steps and those that depend on them.</p>
      )}
    </Section>
  );
}
