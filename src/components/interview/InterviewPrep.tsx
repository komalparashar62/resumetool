"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, EmptyState, ErrorState, Field, FixtureLabel, Input, LoadingState, Notice, Select, StaleBadge, TaskStatusBadge, formatDate, toast } from "@/components/ui";
import { QUESTION_CATEGORIES } from "@/lib/interview/categories";
import type { PlanViewData } from "./types";
import { QuestionCard } from "./QuestionCard";
import { PrepSchedule } from "./PrepSchedule";
import { RoundsEditor } from "./RoundsEditor";

export function InterviewPrep({ jobId }: { jobId: string }) {
  const { data, error, isLoading, mutate } = useApi<PlanViewData>(`/api/jobs/${jobId}/interview-plan`);
  const [busy, setBusy] = useState<null | "generate" | "refresh" | "settings">(null);
  const [date, setDate] = useState("");
  const [hours, setHours] = useState("");
  const [roundFilter, setRoundFilter] = useState("all");
  const [catFilter, setCatFilter] = useState("all");

  useEffect(() => {
    setDate(data?.plan?.interviewDate ?? "");
    setHours(data?.plan?.hoursPerDay != null ? String(data.plan.hoursPerDay) : "");
  }, [data?.plan?.id, data?.plan?.interviewDate, data?.plan?.hoursPerDay]);

  const hoursNum = hours.trim() ? Number(hours) : null;
  const hoursInvalid = hoursNum != null && (!isFinite(hoursNum) || hoursNum < 0.25 || hoursNum > 16);

  const generate = async () => {
    setBusy("generate");
    try {
      const r = await api<PlanViewData>(`/api/jobs/${jobId}/interview-plan`, { method: "POST", body: { interviewDate: date || null, hoursPerDay: hoursNum } });
      await mutate(r, { revalidate: false });
      toast(r.plan?.status === "partial" ? "Plan saved with limitations — see notice" : "Preparation plan generated", r.plan?.status === "partial" ? "neutral" : "green");
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const refreshResearch = async () => {
    setBusy("refresh");
    try {
      await mutate(await api<PlanViewData>(`/api/jobs/${jobId}/interview-plan/refresh-research`, { method: "POST" }), { revalidate: false });
      toast("Company-specific questions refreshed");
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const saveSettings = async () => {
    setBusy("settings");
    try {
      await mutate(await api<PlanViewData>(`/api/jobs/${jobId}/interview-plan`, { method: "PATCH", body: { interviewDate: date || null, hoursPerDay: hoursNum } }), { revalidate: false });
      toast("Schedule updated — completed tasks kept");
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };

  if (isLoading && !data) return <LoadingState label="Loading interview preparation…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const plan = data.plan;
  const ex = plan?.extras ?? {};
  const rounds = plan?.rounds ?? [];
  const roundOf = (qid: string) => ex.questionBasis?.[qid]?.round ?? null;
  const qs = data.questions.filter((q) => (catFilter === "all" || q.category === catFilter) && (roundFilter === "all" || (roundFilter === "none" ? !roundOf(q.id) : roundOf(q.id) === roundFilter)));
  const byCat = QUESTION_CATEGORIES.map((c) => ({ ...c, items: qs.filter((q) => q.category === c.key) })).filter((c) => c.items.length);
  const other = qs.filter((q) => !QUESTION_CATEGORIES.some((c) => c.key === q.category));

  const settings = (
    <div className="grid gap-2 sm:grid-cols-[auto_auto_auto] sm:items-end">
      <Field label="Interview date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
      <Field label="Study hours per day" error={hoursInvalid ? "Enter 0.25–16 hours" : null}>
        {(id) => <Input id={id} type="number" min={0.25} max={16} step={0.25} value={hours} onChange={(e) => setHours(e.target.value)} placeholder="optional" />}
      </Field>
      {plan && (
        <Button loading={busy === "settings"} disabled={hoursInvalid} onClick={saveSettings}>
          Update schedule
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Interview preparation</h2>
          <p className="text-sm text-slate-600">
            {plan ? (
              <>
                Plan version {plan.version} · generated {formatDate(plan.createdAt, true)} · <TaskStatusBadge status={plan.status} /> <StaleBadge stale={plan.stale} /> <FixtureLabel isFixture={plan.isFixture} />
              </>
            ) : (
              "No plan yet. Questions are likely, not guaranteed."
            )}
          </p>
        </div>
        <Button variant="primary" loading={busy === "generate"} disabled={hoursInvalid} onClick={generate}>
          {plan ? "Regenerate plan" : "Generate plan"}
        </Button>
      </div>

      {!data.aiConfigured && (
        <Notice tone="amber" title="AI provider not configured">
          The schedule can still be built and you can add your own questions and answers.{" "}
          <Link href="/settings?tab=providers" className="underline">
            Configure a provider
          </Link>{" "}
          to generate questions.
        </Notice>
      )}
      {plan?.stale && <Notice tone="amber">Your profile or the job changed since this plan was generated. Regenerate when ready — completed tasks and your answers are kept.</Notice>}
      {ex.error && <Notice tone="amber" title="Plan saved with limitations">{ex.error}</Notice>}
      {plan && !ex.researchAvailable && (
        <Notice tone="neutral" title="Company research unavailable">
          Company-specific questions are generic and flagged.{" "}
          <Link className="underline" href={`/jobs/${jobId}/company`}>
            Research the company or paste sources
          </Link>
          , then refresh company questions.
        </Notice>
      )}
      {data.newerResearch && (
        <Notice tone="blue" title="New company research available">
          <div className="flex flex-wrap items-center gap-2">
            Refresh only the company-specific questions; everything else (answers, rounds, tasks) is kept.
            <Button loading={busy === "refresh"} onClick={refreshResearch}>
              Refresh company questions
            </Button>
          </div>
        </Notice>
      )}
      {busy === "generate" && <LoadingState label="Generating questions and schedule…" />}

      <section aria-labelledby="settings-h" className="rounded-lg border border-slate-200 bg-white p-4">
        <h3 id="settings-h" className="mb-2 text-sm font-semibold text-slate-900">
          Interview date and study time
        </h3>
        {settings}
      </section>

      {!plan && busy !== "generate" && <EmptyState title="No preparation plan yet" description="Generate a plan from your approved evidence, the job requirements, company research (if available) and previous interview feedback." />}

      {plan && (
        <>
          <section aria-labelledby="rounds-h" className="rounded-lg border border-slate-200 bg-white p-4">
            <h3 id="rounds-h" className="mb-2 text-sm font-semibold text-slate-900">
              Interview rounds
            </h3>
            <p className="mb-2 text-xs text-slate-500">Rounds marked “reported” come from the employer, recruiter or your tracker; others are inferred preparation topics.</p>
            <RoundsEditor jobId={jobId} rounds={rounds} onSaved={() => mutate()} />
          </section>

          {data.revisionSummary && (
            <section aria-labelledby="summary-h" className="rounded-lg border border-slate-200 bg-white p-4">
              <h3 id="summary-h" className="mb-2 text-sm font-semibold text-slate-900">
                Revision summary
              </h3>
              <ul className="grid gap-1 text-sm text-slate-700 sm:grid-cols-2">
                <li>
                  Tasks completed: {data.revisionSummary.tasksCompleted} of {data.revisionSummary.tasksTotal}
                  {data.revisionSummary.completionPercent != null && ` (${data.revisionSummary.completionPercent}%)`}
                </li>
                <li>Questions needing your real example: {data.revisionSummary.questionsNeedingEvidence}</li>
                <li>Questions without a saved answer: {data.revisionSummary.questionsWithoutAnswer}</li>
                <li>Stories to review: {data.revisionSummary.storyIdsToReview.map((id) => data.stories[id]?.title).filter(Boolean).join(", ") || "none linked"}</li>
                {data.revisionSummary.focusGaps.length > 0 && <li className="sm:col-span-2">Focus gaps: {data.revisionSummary.focusGaps.join("; ")}</li>}
                {data.revisionSummary.overdueTasks.length > 0 && <li className="sm:col-span-2 text-amber-800">Overdue: {data.revisionSummary.overdueTasks.join("; ")}</li>}
              </ul>
              {ex.revision?.fromVersion && (
                <p className="mt-2 text-xs text-slate-500">
                  Regenerated from version {ex.revision.fromVersion}: {ex.revision.preservedAnswers} answer(s) and {ex.revision.preservedCompletedTasks} completed task(s) kept.
                </p>
              )}
            </section>
          )}

          <section aria-labelledby="schedule-h" className="rounded-lg border border-slate-200 bg-white p-4">
            <h3 id="schedule-h" className="mb-2 text-sm font-semibold text-slate-900">
              Preparation checklist
            </h3>
            <PrepSchedule data={data} onChanged={() => mutate()} />
          </section>

          <section aria-labelledby="questions-h" className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
              <h3 id="questions-h" className="text-sm font-semibold text-slate-900">
                Likely questions ({data.questions.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                <Field label="Round">
                  {(id) => <Select id={id} value={roundFilter} onChange={(e) => setRoundFilter(e.target.value)} options={[{ value: "all", label: "All rounds" }, ...rounds.map((r) => ({ value: r.name, label: r.name })), { value: "none", label: "No round" }]} />}
                </Field>
                <Field label="Category">
                  {(id) => <Select id={id} value={catFilter} onChange={(e) => setCatFilter(e.target.value)} options={[{ value: "all", label: "All categories" }, ...QUESTION_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))]} />}
                </Field>
              </div>
            </div>
            {qs.length === 0 && <p className="text-sm text-slate-500">No questions match. {data.questions.length === 0 ? "Add your own below or generate the plan when an AI provider is available." : ""}</p>}
            {byCat.map((c) => (
              <div key={c.key} className="mb-3">
                <h4 className="mb-1 text-xs font-semibold uppercase text-slate-500">{c.label}</h4>
                <ul className="flex flex-col gap-2">
                  {c.items.map((q) => (
                    <QuestionCard key={q.id} q={q} data={data} onChanged={() => mutate()} />
                  ))}
                </ul>
              </div>
            ))}
            {other.length > 0 && (
              <ul className="flex flex-col gap-2">
                {other.map((q) => (
                  <QuestionCard key={q.id} q={q} data={data} onChanged={() => mutate()} />
                ))}
              </ul>
            )}
            <AddQuestion planId={plan.id} onAdded={() => mutate()} />
          </section>

          <Extras data={data} />
        </>
      )}
    </div>
  );
}

function AddQuestion({ planId, onAdded }: { planId: string; onAdded: () => void }) {
  const [question, setQuestion] = useState("");
  const [category, setCategory] = useState("behavioural");
  const [hyp, setHyp] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-3 grid gap-2 rounded-md border border-dashed border-slate-300 p-3 sm:grid-cols-[2fr_1fr_auto_auto] sm:items-end">
      <Field label="Add your own question">{(id) => <Input id={id} value={question} onChange={(e) => setQuestion(e.target.value)} />}</Field>
      <Field label="Category">{(id) => <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)} options={QUESTION_CATEGORIES.map((c) => ({ value: c.key, label: c.label }))} />}</Field>
      <Checkbox label="Hypothetical case" checked={hyp} onChange={setHyp} />
      <Button
        loading={busy}
        disabled={!question.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            await api(`/api/interview-plans/${planId}/questions`, { method: "POST", body: { question, category, isHypothetical: hyp } });
            setQuestion("");
            onAdded();
          } catch (e) {
            toast(errorMessage(e), "red");
          } finally {
            setBusy(false);
          }
        }}
      >
        Add question
      </Button>
    </div>
  );
}

function Extras({ data }: { data: PlanViewData }) {
  const ex = data.plan!.extras;
  const block = (title: string, text: string | null | undefined, note?: string) =>
    text ? (
      <div>
        <h4 className="text-xs font-semibold uppercase text-slate-500">{title}</h4>
        {note && <p className="text-xs text-slate-500">{note}</p>}
        <p className="whitespace-pre-wrap text-sm text-slate-700">{text}</p>
      </div>
    ) : null;
  const list = (title: string, items?: string[]) =>
    items?.length ? (
      <div>
        <h4 className="text-xs font-semibold uppercase text-slate-500">{title}</h4>
        <ul className="list-disc pl-5 text-sm text-slate-700">
          {items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </div>
    ) : null;
  const evidence = (ex.extrasEvidenceIds ?? []).map((id) => data.evidence[id]?.claim).filter(Boolean) as string[];
  const any = ex.introduction || ex.motivationRole || ex.motivationCompany || ex.jobChangeGuidance || ex.compensationPrep || ex.questionsForRecruiter?.length || ex.questionsForHiringManager?.length || ex.unknowns?.length || ex.feedbackLessons?.length;
  return (
    <section aria-labelledby="extras-h" className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 id="extras-h" className="mb-2 text-sm font-semibold text-slate-900">
        Introduction, motivation and questions to ask
      </h3>
      {!any && <p className="text-sm text-slate-500">Not generated yet.</p>}
      <div className="flex flex-col gap-3">
        {block("Introduction", ex.introduction, "Draft — verify every statement against your approved evidence.")}
        {evidence.length > 0 && list("Evidence used in the introduction", evidence)}
        {block("Motivation for the role", ex.motivationRole)}
        {block("Motivation for the company", ex.motivationCompany ?? (ex.researchAvailable ? null : "Company research unavailable — write this from your own knowledge of the employer."))}
        {block("Explaining your job change (honestly)", ex.jobChangeGuidance)}
        {list("Questions to ask the recruiter", ex.questionsForRecruiter)}
        {list("Questions to ask the hiring manager", ex.questionsForHiringManager)}
        {block("Compensation discussion preparation", ex.compensationPrep, "No figures are suggested without a credible source.")}
        {list("Lessons from previous interviews", ex.feedbackLessons)}
        {list("Unknowns", ex.unknowns)}
        {(ex.feedbackUsed ?? 0) > 0 && <Badge tone="blue">Used {ex.feedbackUsed} previous feedback record(s)</Badge>}
      </div>
    </section>
  );
}

