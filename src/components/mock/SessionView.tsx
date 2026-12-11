"use client";
import { useEffect, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, ErrorState, Field, Input, LoadingState, Notice, Section, Table, Textarea, toast } from "@/components/ui";
import { DIMENSION_LABEL, RUBRIC_DIMENSIONS, type RubricDimension } from "@/lib/mock/rubric";
import type { RubricScore } from "@/lib/db/schema";
import { ActionError } from "@/components/outreach/common";
import { RubricTable, SelfReviewForm } from "./RubricViews";
import { SpeechInput } from "./SpeechInput";

interface Turn {
  id: string;
  idx: number;
  attempt: number;
  question: string;
  category: string | null;
  answer: string | null;
  followupQuestion: string | null;
  followupAnswer: string | null;
  rubric: RubricScore[];
  overallNote: string | null;
  evaluationStatus: string;
}
interface Detail {
  session: any;
  turns: Turn[];
  current: Turn | null;
  job: { id: string; title: string; companyName: string | null } | null;
  averages: { dimensions: Record<string, { average: number | null; count: number }>; overall: number | null; evaluatedCount: number };
  canAskNext: boolean;
  evaluationError?: { code: string; message: string } | null;
}

const STATUS_TONE: Record<string, "green" | "amber" | "neutral" | "blue"> = { active: "blue", paused: "amber", completed: "green", abandoned: "neutral" };

export function SessionView({ id, aiConfigured, onChanged, onDeleted }: { id: string; aiConfigured: boolean; onChanged: () => void; onDeleted: () => void }) {
  const { data, error, isLoading, mutate } = useApi<Detail>(`/api/mock-interviews/${id}`);
  const [answer, setAnswer] = useState("");
  const [followup, setFollowup] = useState("");
  const [ownQuestion, setOwnQuestion] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [evalError, setEvalError] = useState<{ code: string; message: string } | null>(null);
  const [selfReviewOpen, setSelfReviewOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const cur = data?.current ?? null;

  useEffect(() => {
    setAnswer(cur?.answer ?? "");
    setFollowup(cur?.followupAnswer ?? "");
    setSelfReviewOpen(false);
    setEvalError(null);
  }, [cur?.id]);

  if (isLoading) return <LoadingState label="Loading session…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const s = data.session;
  const active = s.status === "active";

  const act = async (key: string, url: string, body?: unknown, after?: (d: Detail) => void) => {
    setBusy(key);
    setActionError(null);
    try {
      const d = await api<Detail>(url, { body: body ?? {} });
      await mutate(d, { revalidate: false });
      after?.(d);
      onChanged();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(null);
    }
  };
  const base = `/api/mock-interviews/${s.id}`;
  const submit = (evaluate: boolean) =>
    act(evaluate ? "answer" : "save", `${base}/turns/${cur!.id}/answer`, { answer, evaluate }, (d) => {
      setEvalError(d.evaluationError ?? null);
      if (!evaluate) toast("Answer saved");
      else if (d.evaluationError) toast("Answer saved, but evaluation failed", "red");
    });
  const remove = async () => {
    setBusy("delete");
    try {
      await api(base, { method: "DELETE" });
      setDelOpen(false);
      onDeleted();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const asked = new Set(data.turns.map((t) => t.idx)).size;
  const past = data.turns.filter((t) => t.id !== cur?.id);

  return (
    <div className="space-y-4">
      <Section>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            {s.role} · {s.round.replace(/_/g, " ")} · {s.difficulty}
          </h2>
          <Badge tone={STATUS_TONE[s.status] ?? "neutral"}>{s.status[0].toUpperCase() + s.status.slice(1)}</Badge>
          {s.model === "test-fixture" && <Badge tone="red">TEST FIXTURE — not real AI output</Badge>}
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Question {Math.min(s.currentIndex + 1, s.totalQuestions)} of {s.totalQuestions} · {asked} asked
          {data.job ? ` · ${data.job.title}${data.job.companyName ? ` at ${data.job.companyName}` : ""}` : ""}
          {s.companyFocus ? " · company focus (uses your latest saved research)" : ""}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {s.status === "active" && (
            <Button onClick={() => act("pause", `${base}/pause`)} loading={busy === "pause"}>
              Pause
            </Button>
          )}
          {s.status === "paused" && (
            <Button variant="primary" onClick={() => act("resume", `${base}/resume`)} loading={busy === "resume"}>
              Resume
            </Button>
          )}
          {s.status !== "completed" && (
            <Button onClick={() => act("end", `${base}/end`)} loading={busy === "end"}>
              End session &amp; see summary
            </Button>
          )}
          <Button variant="ghost" onClick={() => setDelOpen(true)}>
            Delete session
          </Button>
        </div>
        {s.status === "paused" && <Notice tone="amber">Paused. Your answers are saved; resume to continue from question {s.currentIndex + 1}.</Notice>}
      </Section>

      <ActionError error={actionError} manual="You can type your own question below, answer it, and score it yourself with the self-review rubric." />

      {s.status !== "completed" && (
        <Section title={cur ? `Question ${cur.idx + 1}${cur.attempt > 1 ? ` (attempt ${cur.attempt})` : ""}` : "Next question"}>
          {cur ? (
            <div className="space-y-3">
              <p className="text-base text-slate-900">{cur.question}</p>
              <Field label="Your answer" hint="Your answer is saved before it is evaluated, so nothing is lost if evaluation fails.">
                {(fid) => <Textarea id={fid} value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={!active} className="min-h-[180px]" />}
              </Field>
              <SpeechInput onText={(t) => setAnswer((a) => (a ? `${a} ${t}` : t))} disabled={!active} />
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => submit(true)} loading={busy === "answer"} disabled={!active || !answer.trim() || !aiConfigured} title={!aiConfigured ? "No AI provider — save and self-review instead" : undefined}>
                  Submit for feedback
                </Button>
                <Button onClick={() => submit(false)} loading={busy === "save"} disabled={!active || !answer.trim() || answer === (cur.answer ?? "")}>
                  Save answer only
                </Button>
                {cur.answer && (
                  <Button onClick={() => act("retry", `${base}/turns/${cur.id}/retry`)} loading={busy === "retry"} disabled={!active}>
                    Retry this question
                  </Button>
                )}
              </div>
              {(cur.evaluationStatus === "failed" || evalError) && (
                <Notice tone="amber" title="Your answer is saved, but evaluation failed">
                  <p>{evalError?.message ?? "The last evaluation attempt did not complete."}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button onClick={() => act("evaluate", `${base}/turns/${cur.id}/evaluate`, {}, (d) => setEvalError(d.evaluationError ?? null))} loading={busy === "evaluate"} disabled={!aiConfigured}>
                      Retry evaluation
                    </Button>
                    <Button onClick={() => setSelfReviewOpen(true)}>Review it myself</Button>
                  </div>
                </Notice>
              )}
              {cur.answer && cur.evaluationStatus === "pending" && !selfReviewOpen && (
                <p className="text-sm text-slate-600">
                  Answer saved, not yet evaluated.{" "}
                  <button type="button" className="underline" onClick={() => setSelfReviewOpen(true)}>
                    Score it yourself
                  </button>
                  {aiConfigured && (
                    <>
                      {" "}or{" "}
                      <button type="button" className="underline" onClick={() => act("evaluate", `${base}/turns/${cur.id}/evaluate`, {}, (d) => setEvalError(d.evaluationError ?? null))}>
                        request AI feedback
                      </button>
                    </>
                  )}
                </p>
              )}
              {selfReviewOpen && cur.answer && <SelfReviewForm busy={busy === "self"} onSubmit={(rubric, note) => act("self", `${base}/turns/${cur.id}/self-review`, { rubric, note }, () => setSelfReviewOpen(false))} />}
              {cur.rubric.length > 0 && <RubricTable rubric={cur.rubric} note={cur.overallNote} />}
              {cur.followupQuestion && (
                <div className="space-y-2 rounded-md border border-slate-200 p-3">
                  <p className="text-sm font-medium text-slate-800">Follow-up: {cur.followupQuestion}</p>
                  <Field label="Your follow-up answer">{(fid) => <Textarea id={fid} value={followup} onChange={(e) => setFollowup(e.target.value)} disabled={!active} />}</Field>
                  <Button onClick={() => act("followup", `${base}/turns/${cur.id}/followup`, { answer: followup }, () => toast("Follow-up answer saved"))} loading={busy === "followup"} disabled={!active || !followup.trim()}>
                    Save follow-up answer
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-600">{active ? "Ready for the first question." : "Resume the session to continue."}</p>
          )}
          {active && data.canAskNext && (
            <div className="mt-4 space-y-2 border-t border-slate-200 pt-3">
              <Button variant="primary" onClick={() => act("next", `${base}/next`)} loading={busy === "next"} disabled={!aiConfigured}>
                {cur ? "Next question" : "Ask first question"}
              </Button>
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Or use your own question" className="min-w-[16rem] flex-1">
                  {(fid) => <Input id={fid} value={ownQuestion} onChange={(e) => setOwnQuestion(e.target.value)} placeholder="e.g. a question from your prep plan" />}
                </Field>
                <Button onClick={() => act("own", `${base}/next`, { question: ownQuestion }, () => setOwnQuestion(""))} loading={busy === "own"} disabled={!ownQuestion.trim()}>
                  Ask this question
                </Button>
              </div>
            </div>
          )}
          {active && cur?.answer && !data.canAskNext && <p className="mt-3 text-sm text-slate-700">That was the last question. End the session to see your summary.</p>}
        </Section>
      )}

      {s.status === "completed" && s.summary && <SummaryView sessionId={s.id} summary={s.summary} hasJob={!!s.jobId} turns={data.turns} />}

      {past.length > 0 && (
        <Section title="Earlier questions and attempts">
          <ul className="space-y-2">
            {past.map((t) => (
              <li key={t.id}>
                <details className="rounded-md border border-slate-200 p-2 text-sm">
                  <summary className="cursor-pointer">
                    Q{t.idx + 1}
                    {t.attempt > 1 ? ` attempt ${t.attempt}` : ""}: {t.question}{" "}
                    <span className="text-xs text-slate-500">({t.evaluationStatus === "self_reviewed" ? "self-reviewed" : t.evaluationStatus})</span>
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap text-slate-800">{t.answer ?? "(no answer)"}</p>
                  {t.rubric.length > 0 && (
                    <div className="mt-2">
                      <RubricTable rubric={t.rubric} note={t.overallNote} />
                    </div>
                  )}
                  {t.followupQuestion && (
                    <p className="mt-2 text-slate-700">
                      Follow-up: {t.followupQuestion} — {t.followupAnswer ?? "(not answered)"}
                    </p>
                  )}
                </details>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <ConfirmDialog open={delOpen} onClose={() => setDelOpen(false)} onConfirm={remove} loading={busy === "delete"} danger title="Delete session" confirmLabel="Delete" impact="All questions, answers and feedback in this session will be deleted. Tasks already added to a prep plan stay." />
    </div>
  );
}

function SummaryView({ sessionId, summary, hasJob, turns }: { sessionId: string; summary: any; hasJob: boolean; turns: Turn[] }) {
  const items: { key: string; text: string; label: string }[] = [
    ...(summary.improvements ?? []).map((i: any, n: number) => ({ key: `s${n}`, text: i.text, label: DIMENSION_LABEL[i.dimension as RubricDimension] ?? i.dimension })),
  ];
  const extra = turns
    .flatMap((t) => t.rubric.filter((r) => r.score <= 2).map((r) => ({ key: `${t.id}-${r.dimension}`, text: r.improvement, label: `Q${t.idx + 1} · ${DIMENSION_LABEL[r.dimension as RubricDimension]}` })))
    .filter((x) => !items.some((i) => i.text === x.text));
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; skipped: number; planId: string | null } | null>(null);
  const all = [...items, ...extra];
  const transfer = async () => {
    setBusy(true);
    try {
      const r = await api<any>(`/api/mock-interviews/${sessionId}/transfer`, { body: { items: all.filter((i) => picked.includes(i.key)).map((i) => ({ title: i.text, description: `Practice from mock interview (${i.label}).` })) } });
      setResult({ created: r.tasks.length, skipped: r.skipped, planId: r.planId });
      setPicked([]);
      toast(`${r.tasks.length} task(s) added to your prep plan`);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Session summary" description={`Averages are computed from the latest attempt of each answered question (${summary.evaluatedCount} AI-evaluated, ${summary.selfReviewedCount} self-reviewed; ${summary.answeredCount} of ${summary.askedCount} answered).`}>
      <Table
        columns={[
          { key: "dim", label: "Dimension" },
          { key: "avg", label: "Average" },
          { key: "n", label: "Answers scored" },
        ]}
        rows={[
          ...RUBRIC_DIMENSIONS.map((d) => ({ __key: d, dim: DIMENSION_LABEL[d], avg: summary.averages.dimensions[d]?.average != null ? `${summary.averages.dimensions[d].average}/5` : "Not scored", n: String(summary.averages.dimensions[d]?.count ?? 0) })),
          { __key: "overall", dim: <strong>Overall</strong>, avg: <strong>{summary.averages.overall != null ? `${summary.averages.overall}/5` : "Not scored"}</strong>, n: "" },
        ]}
      />
      {summary.note && <p className="mt-2 text-sm text-slate-700">{summary.note}</p>}
      {summary.source === "deterministic" && <p className="mt-1 text-xs text-slate-500">Top improvements were selected from your lowest-scoring dimensions{summary.summaryError ? " (AI summary unavailable)" : ""}.</p>}
      <fieldset className="mt-3 space-y-1">
        <legend className="text-sm font-medium text-slate-800">Transfer practice tasks to your interview prep plan</legend>
        {!all.length && <p className="text-sm text-slate-600">No scored answers, so there are no improvement items.</p>}
        {all.map((i) => (
          <Checkbox key={i.key} checked={picked.includes(i.key)} onChange={(v) => setPicked((p) => (v ? [...p, i.key] : p.filter((x) => x !== i.key)))} label={<span><span className="text-xs text-slate-500">{i.label}:</span> {i.text}</span>} />
        ))}
      </fieldset>
      {!!all.length && (
        <Button className="mt-2" variant="primary" onClick={transfer} loading={busy} disabled={!picked.length}>
          Add selected to plan
        </Button>
      )}
      {result && (
        <Notice tone="green">
          Added {result.created} task(s){result.skipped ? `; ${result.skipped} already in your plan` : ""}.{" "}
          {result.planId ? "They appear in the job's interview prep plan." : hasJob ? "This job has no prep plan yet — the tasks are saved for the job and will show once a plan exists." : "No job was selected, so the tasks are saved as general practice tasks."}
        </Notice>
      )}
    </Section>
  );
}
