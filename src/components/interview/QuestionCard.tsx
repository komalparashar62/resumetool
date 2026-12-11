"use client";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Badge, Button, Dialog, Field, Input, Textarea, toast } from "@/components/ui";
import { categoryLabel } from "@/lib/interview/categories";
import type { PlanViewData, Question } from "./types";

export function QuestionCard({ q, data, onChanged }: { q: Question; data: PlanViewData; onChanged: () => void }) {
  const [answer, setAnswer] = useState(q.userAnswer ?? "");
  const [saving, setSaving] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  useEffect(() => setAnswer(q.userAnswer ?? ""), [q.id, q.userAnswer]);
  const basis = data.plan?.extras.questionBasis?.[q.id];
  const dirty = answer !== (q.userAnswer ?? "");

  const save = async () => {
    setSaving(true);
    try {
      await api(`/api/interview-questions/${q.id}`, { method: "PATCH", body: { userAnswer: answer } });
      toast("Answer saved");
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="rounded-md border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-medium text-slate-900">{q.question}</p>
        <div className="flex flex-wrap gap-1">
          <Badge>{categoryLabel(q.category)}</Badge>
          {basis?.round && <Badge tone="blue">Round: {basis.round}</Badge>}
          {q.isHypothetical ? <Badge tone="violet">Hypothetical case</Badge> : <Badge tone="green">Personal example</Badge>}
          {q.status === "needs_evidence" && <Badge tone="amber">Needs your real example</Badge>}
          {q.source === "feedback" && <Badge tone="blue">Asked in a real interview</Badge>}
          {q.source === "user" && <Badge>Added by you</Badge>}
          {basis && <Badge tone={basis.basis === "reported" ? "green" : "neutral"}>{basis.basis === "reported" ? "Reported (research/feedback)" : "Inferred"}</Badge>}
        </div>
      </div>
      {q.intent && <p className="mt-1 text-sm text-slate-600">Intent: {q.intent}</p>}

      {(q.evidenceIds.length > 0 || q.storyIds.length > 0) && (
        <div className="mt-2 text-sm">
          <p className="text-xs font-medium uppercase text-slate-500">Suggested evidence and stories</p>
          <ul className="list-disc pl-5 text-slate-700">
            {q.evidenceIds.map((id) => (
              <li key={id}>
                {data.evidence[id]?.claim ?? "Evidence no longer available"} {data.evidence[id] && data.evidence[id].status !== "approved" && <Badge tone="amber">No longer approved</Badge>}
              </li>
            ))}
            {q.storyIds.map((id) => (
              <li key={id}>
                Story: {data.stories[id]?.title ?? "Story no longer available"} {data.stories[id] && !data.stories[id].result && <span className="text-xs text-slate-500">(result not recorded — do not invent one)</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {basis && basis.findingIds.length > 0 && (
        <div className="mt-2 text-sm">
          <p className="text-xs font-medium uppercase text-slate-500">Based on company research</p>
          <ul className="list-disc pl-5 text-slate-700">
            {basis.findingIds.map((id) => (
              <li key={id}>{data.findings[id] ? `${data.findings[id].claim} (${data.findings[id].section}, ${data.findings[id].type})` : "Finding from an earlier snapshot"}</li>
            ))}
          </ul>
        </div>
      )}
      {q.answerOutline && (
        <div className="mt-2">
          <p className="text-xs font-medium uppercase text-slate-500">Suggested answer structure</p>
          <p className="whitespace-pre-wrap text-sm text-slate-700">{q.answerOutline}</p>
        </div>
      )}
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <ListBlock title="Follow-ups" items={q.followups} />
        <ListBlock title="Assessment criteria" items={q.rubric} />
        <ListBlock title="Gaps / follow-up questions for you" items={q.gaps} tone="amber" />
      </div>

      <Field label="Your answer" className="mt-3" hint={q.isHypothetical ? "Hypothetical case: state assumptions explicitly." : "Use only real examples; never invent results."}>
        {(id) => <Textarea id={id} rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} />}
      </Field>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="primary" loading={saving} disabled={!dirty} onClick={save}>
          Save answer
        </Button>
        <Button onClick={() => setStoryOpen(true)}>
          Save as STAR story draft
        </Button>
        {q.source === "user" && (
          <Button
            variant="ghost"
            onClick={async () => {
              try {
                await api(`/api/interview-questions/${q.id}`, { method: "DELETE" });
                onChanged();
              } catch (e) {
                toast(errorMessage(e), "red");
              }
            }}
          >
            Delete question
          </Button>
        )}
      </div>
      <StoryDialog open={storyOpen} onClose={() => setStoryOpen(false)} q={q} answer={answer} />
    </li>
  );
}

function ListBlock({ title, items, tone }: { title: string; items: string[]; tone?: "amber" }) {
  if (!items.length) return null;
  return (
    <div className={tone === "amber" ? "rounded bg-amber-50 p-2" : "rounded bg-slate-50 p-2"}>
      <p className="text-xs font-medium uppercase text-slate-500">{title}</p>
      <ul className="list-disc pl-4 text-sm text-slate-700">
        {items.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

function StoryDialog({ open, onClose, q, answer }: { open: boolean; onClose: () => void; q: Question; answer: string }) {
  const [f, setF] = useState({ title: "", situation: "", task: "", action: "", result: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setF({ title: q.question.slice(0, 120), situation: "", task: "", action: answer, result: "" });
  }, [open, q.question, answer]);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/interview-questions/${q.id}/story`, { method: "POST", body: { ...f, result: f.result.trim() || null } });
      toast("Draft story saved — review and approve it in your story bank");
      onClose();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Save as STAR story draft"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save draft story
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <p className="text-sm text-slate-600">The story is saved as a draft and is not used as a fact until you approve it. Leave Result empty if you have no verified outcome.</p>
        <Field label="Title">{(id) => <Input id={id} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
        {(["situation", "task", "action", "result"] as const).map((k) => (
          <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
            {(id) => <Textarea id={id} rows={2} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
          </Field>
        ))}
      </div>
    </Dialog>
  );
}
