"use client";
import { useMemo, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, CopyButton, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Section, Select, TagInput, Textarea, formatDate, toast } from "@/components/ui";
import { findPlaceholders } from "@/lib/outreach/checks";
import { ActionError, ProviderNotice, WarningList, jobLabel, type EvidenceOption, type JobOption } from "@/components/outreach/common";
import { FieldValuesPanel } from "./FieldValuesPanel";

interface Answer {
  id: string;
  question: string;
  answer: string;
  tags: string[];
  evidenceIds: string[];
  jobId: string | null;
  isTemplate: boolean;
  updatedAt: string;
  job: { id: string; title: string; companyName: string | null } | null;
  placeholders: string[];
}

const empty = { id: null as string | null, question: "", answer: "", tags: [] as string[], evidenceIds: [] as string[], jobId: "", isTemplate: true };

export function ScreeningStudio({ jobs, evidence, aiConfigured }: { jobs: JobOption[]; evidence: EvidenceOption[]; aiConfigured: boolean }) {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState("");
  const [jobFilter, setJobFilter] = useState("");
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (tag) params.set("tag", tag);
  if (jobFilter) params.set("jobId", jobFilter);
  const { data, error, isLoading, mutate } = useApi<{ answers: Answer[] }>(`/api/screening-answers${params.toString() ? `?${params}` : ""}`);
  const all = useApi<{ answers: Answer[] }>("/api/screening-answers");
  const tags = useMemo(() => [...new Set((all.data?.answers ?? []).flatMap((a) => a.tags))].sort(), [all.data]);
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<unknown>(null);
  const [draftInfo, setDraftInfo] = useState<{ missing: string[]; warnings: string[] } | null>(null);
  const [delId, setDelId] = useState<string | null>(null);
  const placeholders = findPlaceholders(form.answer);

  const refresh = () => {
    mutate();
    all.mutate();
  };
  const save = async () => {
    setBusy("save");
    try {
      const body = { question: form.question, answer: form.answer, tags: form.tags, evidenceIds: form.evidenceIds, jobId: form.jobId || null, isTemplate: form.isTemplate };
      const r = form.id ? await api<any>(`/api/screening-answers/${form.id}`, { method: "PATCH", body }) : await api<any>("/api/screening-answers", { body });
      toast(form.id ? "Answer updated" : "Answer saved to your library");
      setForm({ ...form, id: r.answer.id });
      refresh();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const draft = async () => {
    setBusy("draft");
    setDraftError(null);
    setDraftInfo(null);
    try {
      const r = await api<any>("/api/screening-answers/draft", { body: { question: form.question, jobId: form.jobId || null } });
      setForm((f) => ({ ...f, answer: r.answer, evidenceIds: r.evidenceIds }));
      setDraftInfo({ missing: r.missingFacts, warnings: r.warnings });
      toast("Draft ready — review, fill the prompts, then save");
    } catch (e) {
      setDraftError(e);
    } finally {
      setBusy(null);
    }
  };
  const remove = async () => {
    if (!delId) return;
    setBusy("delete");
    try {
      await api(`/api/screening-answers/${delId}`, { method: "DELETE" });
      if (form.id === delId) setForm(empty);
      setDelId(null);
      toast("Deleted");
      refresh();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader title="Screening answers" description="A reusable library of application-question answers, plus copyable field values for forms. Nothing is submitted for you." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <Section title={form.id ? "Edit answer" : "New answer"} actions={form.id ? <Button variant="ghost" onClick={() => { setForm(empty); setDraftInfo(null); }}>New answer</Button> : undefined}>
            <div className="space-y-3">
              <ProviderNotice configured={aiConfigured} manual="Write answers yourself; the library, tags, evidence links and copy buttons all work without AI." />
              <Field label="Question" required>{(id) => <Input id={id} value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} placeholder="e.g. Why do you want to work here?" />}</Field>
              <Field label="Answer" hint={placeholders.length ? `${placeholders.length} prompt(s) still to fill: ${placeholders.join(", ")}` : undefined}>
                {(id) => <Textarea id={id} value={form.answer} onChange={(e) => setForm({ ...form, answer: e.target.value })} className="min-h-[140px]" />}
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tags">{(id) => <TagInput id={id} value={form.tags} onChange={(tags) => setForm({ ...form, tags })} placeholder="motivation, salary, visa" />}</Field>
                <Field label="Job (optional)">{(id) => <Select id={id} value={form.jobId} onChange={(e) => setForm({ ...form, jobId: e.target.value, isTemplate: !e.target.value })} options={[{ value: "", label: "Reusable for any job" }, ...jobs.map((j) => ({ value: j.id, label: jobLabel(j) }))]} />}</Field>
              </div>
              <Checkbox label="Reusable template" checked={form.isTemplate} onChange={(v) => setForm({ ...form, isTemplate: v })} />
              <fieldset>
                <legend className="text-sm font-medium text-slate-700">Linked approved evidence</legend>
                {evidence.length ? (
                  <div className="mt-1 max-h-36 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
                    {evidence.map((e) => (
                      <Checkbox key={e.id} label={e.claim} checked={form.evidenceIds.includes(e.id)} onChange={(v) => setForm((f) => ({ ...f, evidenceIds: v ? [...f.evidenceIds, e.id] : f.evidenceIds.filter((x) => x !== e.id) }))} />
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-600">No approved evidence yet.</p>
                )}
              </fieldset>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={save} loading={busy === "save"} disabled={!form.question.trim() || !!busy}>
                  {form.id ? "Save changes" : "Save to library"}
                </Button>
                <Button onClick={draft} loading={busy === "draft"} disabled={!aiConfigured || !form.question.trim() || !!busy}>
                  Draft from my evidence
                </Button>
                <CopyButton text={form.answer} label="Copy answer" />
              </div>
              <ActionError error={draftError} onRetry={draft} manual="Write the answer yourself and save it to the library." />
              {draftInfo && <WarningList title="Facts you need to add (never invented)" items={[...draftInfo.missing, ...draftInfo.warnings]} />}
            </div>
          </Section>
          <Section
            title="Library"
            actions={
              <div className="flex flex-wrap gap-2">
                <Input aria-label="Search answers" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="w-40" />
                <Select aria-label="Filter by tag" value={tag} onChange={(e) => setTag(e.target.value)} options={[{ value: "", label: "All tags" }, ...tags.map((t) => ({ value: t, label: t }))]} />
                <Select aria-label="Filter by job" value={jobFilter} onChange={(e) => setJobFilter(e.target.value)} options={[{ value: "", label: "All jobs" }, ...jobs.map((j) => ({ value: j.id, label: jobLabel(j) }))]} />
              </div>
            }
          >
            {isLoading && <LoadingState />}
            {!!error && <ErrorState error={error} onRetry={() => mutate()} />}
            {data && !data.answers.length && <EmptyState title={q || tag || jobFilter ? "No matching answers" : "Your library is empty"} description="Save answers you reuse often, e.g. motivation, notice period, salary expectations." />}
            {data && data.answers.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {data.answers.map((a) => (
                  <li key={a.id} className="py-2 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900">{a.question}</p>
                        <p className="line-clamp-3 whitespace-pre-wrap text-slate-700">{a.answer || <span className="text-slate-400">(empty)</span>}</p>
                        <div className="mt-1 flex flex-wrap gap-1 text-xs text-slate-500">
                          {a.tags.map((t) => (
                            <Badge key={t}>{t}</Badge>
                          ))}
                          {a.job && <Badge tone="blue">{jobLabel(a.job)}</Badge>}
                          {a.placeholders.length > 0 && <Badge tone="amber">{a.placeholders.length} prompt(s) to fill</Badge>}
                          {a.evidenceIds.length > 0 && <Badge tone="green">{a.evidenceIds.length} evidence</Badge>}
                          <span>Updated {formatDate(a.updatedAt)}</span>
                        </div>
                      </div>
                      <div className="flex gap-1">
                        <CopyButton text={a.answer} />
                        <Button variant="ghost" onClick={() => { setForm({ id: a.id, question: a.question, answer: a.answer, tags: a.tags, evidenceIds: a.evidenceIds, jobId: a.jobId ?? "", isTemplate: a.isTemplate }); setDraftInfo(null); }}>
                          Edit
                        </Button>
                        <Button variant="ghost" onClick={() => setDelId(a.id)}>
                          Delete
                        </Button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <FieldValuesPanel />
      </div>
      <ConfirmDialog open={!!delId} onClose={() => setDelId(null)} onConfirm={remove} loading={busy === "delete"} danger title="Delete answer" confirmLabel="Delete" impact="The answer is removed from your library." />
    </div>
  );
}
