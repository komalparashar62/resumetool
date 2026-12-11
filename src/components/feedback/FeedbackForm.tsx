"use client";
import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Button, Field, Input, Select, Textarea, toast } from "@/components/ui";
import { jobLabel, type JobOption } from "@/components/outreach/common";

export const OUTCOME_LABEL: Record<string, string> = { passed: "Passed / moving forward", rejected: "Rejected", pending: "Waiting for outcome", unknown: "Unknown" };

export function FeedbackForm({ initial, jobs, defaultJobId, onSaved, onCancel }: { initial?: any; jobs: JobOption[]; defaultJobId?: string | null; onSaved: (f: any) => void; onCancel: () => void }) {
  const [jobId, setJobId] = useState<string>(initial?.jobId ?? defaultJobId ?? "");
  const [round, setRound] = useState(initial?.round ?? "");
  const [date, setDate] = useState(initial?.date ?? "");
  const [questions, setQuestions] = useState<{ question: string; answer: string }[]>(initial?.questions?.length ? initial.questions.map((q: any) => ({ question: q.question, answer: q.answer ?? "" })) : [{ question: "", answer: "" }]);
  const [employerFeedback, setEmployerFeedback] = useState(initial?.employerFeedback ?? "");
  const [userReflection, setUserReflection] = useState(initial?.userReflection ?? "");
  const [outcome, setOutcome] = useState(initial?.outcome ?? "unknown");
  const [lessons, setLessons] = useState(initial?.lessons ?? "");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const body = { jobId: jobId || null, round, date, questions: questions.map((q) => ({ question: q.question, answer: q.answer || null })), employerFeedback, userReflection, outcome, lessons };
      const r = initial ? await api<any>(`/api/feedback/${initial.id}`, { method: "PATCH", body }) : await api<any>("/api/feedback", { body });
      toast(initial ? "Feedback updated" : "Feedback recorded");
      onSaved(r.feedback);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  const setQ = (i: number, patch: Partial<{ question: string; answer: string }>) => setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Job">{(id) => <Select id={id} value={jobId} onChange={(e) => setJobId(e.target.value)} options={[{ value: "", label: "Not linked to a job" }, ...jobs.map((j) => ({ value: j.id, label: jobLabel(j) }))]} />}</Field>
        <Field label="Round">{(id) => <Input id={id} value={round} onChange={(e) => setRound(e.target.value)} placeholder="e.g. Hiring manager" />}</Field>
        <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">Questions you were asked and your answers</legend>
        {questions.map((q, i) => (
          <div key={i} className="space-y-1 rounded-md border border-slate-200 p-2">
            <Field label={`Question ${i + 1}`}>{(id) => <Input id={id} value={q.question} onChange={(e) => setQ(i, { question: e.target.value })} />}</Field>
            <Field label="Your answer (as you gave it)">{(id) => <Textarea id={id} value={q.answer} onChange={(e) => setQ(i, { answer: e.target.value })} className="min-h-[60px]" />}</Field>
            {questions.length > 1 && (
              <Button variant="ghost" onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))}>
                Remove question {i + 1}
              </Button>
            )}
          </div>
        ))}
        <Button onClick={() => setQuestions((qs) => [...qs, { question: "", answer: "" }])}>Add question</Button>
      </fieldset>
      <Field label="Employer / recruiter feedback — direct statements only" hint="Only what they actually said or wrote. Keep your interpretation for the next field.">
        {(id) => <Textarea id={id} value={employerFeedback} onChange={(e) => setEmployerFeedback(e.target.value)} />}
      </Field>
      <Field label="Your reflection" hint="Your own view of how it went.">
        {(id) => <Textarea id={id} value={userReflection} onChange={(e) => setUserReflection(e.target.value)} />}
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Outcome">{(id) => <Select id={id} value={outcome} onChange={(e) => setOutcome(e.target.value)} options={Object.entries(OUTCOME_LABEL).map(([value, label]) => ({ value, label }))} />}</Field>
        <Field label="Lessons for next time">{(id) => <Input id={id} value={lessons} onChange={(e) => setLessons(e.target.value)} />}</Field>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" onClick={save} loading={busy}>
          {initial ? "Save changes" : "Save feedback"}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
