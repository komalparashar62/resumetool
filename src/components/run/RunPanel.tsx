"use client";
import { useState } from "react";
import Link from "next/link";
import { mutate as globalMutate } from "swr";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Check, ChevronDown, Circle, Minus, X } from "lucide-react";
import { Button, ErrorState, LoadingState, Notice, Section, Spinner, TaskStatusBadge, cx, formatDate, toast } from "@/components/ui";

const STEP_STATE: Record<string, string> = { not_started: "Not started", queued: "Queued", running: "Running", succeeded: "Done", partial: "Partial", failed: "Failed", stale: "Stale", cancelled: "Cancelled" };

/** Status as an icon plus hidden text, so a long list of steps stays quiet. */
function StepIcon({ status }: { status: string }) {
  const label = STEP_STATE[status] ?? status;
  return (
    <span className="mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center" title={label}>
      <span className="sr-only">{label}:</span>
      {status === "succeeded" ? (
        <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-emerald-500 text-white">
          <Check size={11} strokeWidth={3} aria-hidden />
        </span>
      ) : status === "failed" ? (
        <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-red-600 text-white">
          <X size={11} strokeWidth={3} aria-hidden />
        </span>
      ) : status === "running" || status === "queued" ? (
        <Spinner className="h-3.5 w-3.5 text-indigo-600" />
      ) : status === "cancelled" ? (
        <span className="grid h-[18px] w-[18px] place-items-center rounded-full bg-slate-200 text-slate-500">
          <Minus size={11} strokeWidth={3} aria-hidden />
        </span>
      ) : (
        <Circle size={18} strokeWidth={1.5} className="text-slate-300" aria-hidden />
      )}
    </span>
  );
}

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
  const [showSteps, setShowSteps] = useState(false);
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
        description="One click extracts requirements, matches your evidence, drafts a tailored resume with claim and recruiter reviews, researches the company and prepares interview questions. Nothing is approved, submitted or sent for you."
      >
        <Button variant="primary" loading={busy === "start"} onClick={() => act("start")}>
          Prepare application
        </Button>
      </Section>
    );
  }

  const failed = run.steps.filter((s) => s.status === "failed" || s.status === "cancelled");
  const allDone = run.status === "succeeded";
  const stepsOpen = !allDone || showSteps;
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
              <Button loading={busy === "start"} onClick={() => act("start")}>
                Prepare again
              </Button>
            </>
          )}
        </div>
      }
    >
      {allDone && (
        <button type="button" onClick={() => setShowSteps((v) => !v)} aria-expanded={showSteps} className="flex items-center gap-2 text-[13px] text-slate-600 hover:text-slate-900">
          <StepIcon status="succeeded" />
          All {run.steps.length} steps done
          <ChevronDown size={14} aria-hidden className={cx("text-slate-400 transition-transform", showSteps && "rotate-180")} />
          <span className="sr-only">{showSteps ? "Hide steps" : "Show steps"}</span>
        </button>
      )}
      {stepsOpen && (
        <ol className={cx("divide-y divide-slate-100", allDone && "mt-2")} aria-label="Preparation steps">
          {run.steps.map((s) => (
            <li key={s.key} className="flex items-start gap-3 py-2">
              <StepIcon status={s.status} />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-slate-800">{s.label}</p>
                {s.error && <p className={s.status === "failed" ? "text-[12px] text-red-700" : "text-[12px] text-slate-500"}>{s.error}</p>}
              </div>
              {s.status === "succeeded" && (
                <Link className="text-[12px] text-slate-500 hover:text-indigo-700 hover:underline" href={`/jobs/${jobId}/${STEP_LINK[s.key] ?? ""}`}>
                  Open
                </Link>
              )}
              {!active && (s.status === "failed" || s.status === "cancelled") && (
                <Button className="h-7 px-2 text-xs" loading={busy === `retry${s.key}`} onClick={() => act("retry", [s.key])}>
                  Retry
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}
      {run.nextAction && (
        <div className="mt-4">
          <Notice tone={run.status === "succeeded" ? "neutral" : "amber"} title="Next step">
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
