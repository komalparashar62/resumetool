"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, LoadingState, PageHeader, Section, Select, Textarea, formatDate, toast } from "@/components/ui";
import { ActionError, ProviderNotice, jobLabel, type JobOption } from "@/components/outreach/common";
import { FeedbackForm, OUTCOME_LABEL } from "./FeedbackForm";

const KIND_LABEL: Record<string, string> = { evidence: "Draft evidence", story: "Draft story", prep_gap: "Prep gap for next interview" };
const CREATED_LINK: Record<string, { href: string; label: string }> = {
  evidence: { href: "/profile?tab=evidence", label: "Review in Career Profile → Evidence (draft, not used until you approve it)" },
  story: { href: "/profile?tab=stories", label: "Review in Career Profile → Stories (draft)" },
  prep_task: { href: "/interviews/plans", label: "View in preparation plans" },
};

function FeedbackCard({ f, jobs, aiConfigured, onChanged }: { f: any; jobs: JobOption[]; aiConfigured: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [suggestError, setSuggestError] = useState<unknown>(null);
  const [manualKind, setManualKind] = useState("prep_gap");
  const [manualText, setManualText] = useState("");
  const [created, setCreated] = useState<{ type: string; id: string }[]>([]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const suggest = async () => {
    setBusy("suggest");
    setSuggestError(null);
    try {
      await api(`/api/feedback/${f.id}/suggest`, { body: {} });
      onChanged();
    } catch (e) {
      setSuggestError(e);
    } finally {
      setBusy(null);
    }
  };
  const promote = (kind: string, suggestionIndex: number | null, text?: string) =>
    run(`p${suggestionIndex ?? "m"}`, async () => {
      const r = await api<any>(`/api/feedback/${f.id}/promote`, { body: { kind, suggestionIndex, text: text ?? null } });
      setCreated((c) => [...c, r.created]);
      toast(r.created.type === "prep_task" ? "Added to your prep plan" : `Draft ${r.created.type} created — approve it in your Career Profile to use it`);
      if (suggestionIndex === null) setManualText("");
      onChanged();
    });

  if (editing)
    return (
      <Section title="Edit feedback">
        <FeedbackForm
          initial={f}
          jobs={jobs}
          onSaved={() => {
            setEditing(false);
            onChanged();
          }}
          onCancel={() => setEditing(false)}
        />
      </Section>
    );
  const open = f.suggestions.map((s: any, i: number) => ({ ...s, i }));
  return (
    <Section
      title={`${f.round || "Interview"}${f.date ? ` · ${formatDate(f.date)}` : ""}`}
      description={f.job ? jobLabel(f.job) : "Not linked to a job"}
      actions={
        <>
          <Badge tone={f.outcome === "passed" ? "green" : f.outcome === "rejected" ? "red" : "neutral"}>{OUTCOME_LABEL[f.outcome] ?? f.outcome}</Badge>
          <Button variant="ghost" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button variant="ghost" onClick={() => setDelOpen(true)}>
            Delete
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        {f.questions.length > 0 && (
          <div>
            <h3 className="font-medium text-slate-800">Questions and your answers</h3>
            <ol className="mt-1 list-decimal space-y-1 pl-5">
              {f.questions.map((q: any, i: number) => (
                <li key={i}>
                  <p className="text-slate-900">{q.question}</p>
                  <p className="whitespace-pre-wrap text-slate-600">{q.answer ?? "(answer not recorded)"}</p>
                </li>
              ))}
            </ol>
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-md border border-blue-200 bg-blue-50 p-2">
            <h3 className="font-medium text-blue-900">Employer feedback (direct statements)</h3>
            <p className="whitespace-pre-wrap text-blue-900">{f.employerFeedback ?? "None recorded"}</p>
          </div>
          <div className="rounded-md border border-slate-200 bg-slate-50 p-2">
            <h3 className="font-medium text-slate-800">Your reflection</h3>
            <p className="whitespace-pre-wrap text-slate-700">{f.userReflection ?? "None recorded"}</p>
          </div>
        </div>
        {f.lessons && (
          <p>
            <span className="font-medium">Lessons:</span> {f.lessons}
          </p>
        )}

        <div className="border-t border-slate-200 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium text-slate-800">Suggestions</h3>
            <Button onClick={suggest} loading={busy === "suggest"} disabled={!aiConfigured}>
              {open.length ? "Refresh suggestions" : "Suggest drafts and prep gaps"}
            </Button>
            <span className="text-xs text-slate-500">Nothing is created or approved automatically.</span>
          </div>
          <ActionError error={suggestError} onRetry={suggest} manual="Use the manual form below to create a draft or prep task from your own words." />
          {open.length > 0 && (
            <ul className="mt-2 space-y-2">
              {open.map((s: any) => (
                <li key={s.i} className="rounded-md border border-slate-200 p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="violet">{KIND_LABEL[s.kind] ?? s.kind}</Badge>
                    {s.status !== "suggested" && <Badge tone={s.status === "created" ? "green" : "neutral"}>{s.status === "created" ? "Created" : "Dismissed"}</Badge>}
                  </div>
                  <p className="mt-1 text-slate-900">{s.text}</p>
                  {s.rationale && <p className="text-xs text-slate-500">Why: {s.rationale}</p>}
                  {s.status === "suggested" && (
                    <div className="mt-1 flex flex-wrap gap-2">
                      {s.kind === "prep_gap" ? (
                        <Button onClick={() => promote("prep_gap", s.i)} loading={busy === `p${s.i}`}>
                          Add to prep plan
                        </Button>
                      ) : (
                        <Button onClick={() => promote(s.kind, s.i)} loading={busy === `p${s.i}`}>
                          Create draft {s.kind}
                        </Button>
                      )}
                      <Button variant="ghost" onClick={() => run(`d${s.i}`, async () => { await api(`/api/feedback/${f.id}/dismiss`, { body: { suggestionIndex: s.i } }); onChanged(); })}>
                        Dismiss
                      </Button>
                    </div>
                  )}
                  {s.status === "created" && s.createdType && CREATED_LINK[s.createdType] && (
                    <Link className="mt-1 inline-block text-xs text-indigo-700 underline" href={CREATED_LINK[s.createdType].href}>
                      {CREATED_LINK[s.createdType].label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 grid gap-2 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
            <Field label="Create from your own words">{(id) => <Select id={id} value={manualKind} onChange={(e) => setManualKind(e.target.value)} options={[{ value: "prep_gap", label: "Prep task" }, { value: "evidence", label: "Draft evidence" }, { value: "story", label: "Draft story" }]} />}</Field>
            <Field label="Text">{(id) => <Textarea id={id} value={manualText} onChange={(e) => setManualText(e.target.value)} className="min-h-[40px]" />}</Field>
            <Button onClick={() => promote(manualKind, null, manualText)} loading={busy === "pm"} disabled={!manualText.trim()}>
              Create
            </Button>
          </div>
          {created.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {created.map((c) => (
                <li key={c.id}>
                  <Link className="text-indigo-700 underline" href={CREATED_LINK[c.type]?.href ?? "/profile"}>
                    {CREATED_LINK[c.type]?.label ?? "View"}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={delOpen}
        onClose={() => setDelOpen(false)}
        onConfirm={() =>
          run("delete", async () => {
            await api(`/api/feedback/${f.id}`, { method: "DELETE" });
            setDelOpen(false);
            toast("Feedback deleted");
            onChanged();
          })
        }
        loading={busy === "delete"}
        danger
        title="Delete feedback"
        confirmLabel="Delete"
        impact="This feedback will no longer inform future preparation. Drafts or prep tasks you already created stay, and submitted resumes and applications are not changed."
      />
    </Section>
  );
}

export function FeedbackStudio({ jobs, initialJobId, aiConfigured }: { jobs: JobOption[]; initialJobId: string | null; aiConfigured: boolean }) {
  const router = useRouter();
  const [jobId, setJobId] = useState(initialJobId ?? "");
  const [adding, setAdding] = useState(false);
  const { data, error, isLoading, mutate } = useApi<{ feedback: any[] }>(`/api/feedback${jobId ? `?jobId=${jobId}` : ""}`);
  const changeJob = (v: string) => {
    setJobId(v);
    router.replace(v ? `/interviews/feedback?jobId=${v}` : "/interviews/feedback");
  };
  return (
    <div>
      <PageHeader
        title="Interview feedback"
        description="Record real questions, what the employer said and your own reflection — kept separate. Feedback informs future preparation for the job; it never changes submitted materials."
        actions={
          <Button variant="primary" onClick={() => setAdding(true)} disabled={adding}>
            Record feedback
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Filter by job" className="min-w-[16rem]">
          {(id) => <Select id={id} value={jobId} onChange={(e) => changeJob(e.target.value)} options={[{ value: "", label: "All feedback" }, ...jobs.map((j) => ({ value: j.id, label: jobLabel(j) }))]} />}
        </Field>
      </div>
      <div className="space-y-4">
        <ProviderNotice configured={aiConfigured} manual="Suggestions need an AI provider. You can still record feedback and create draft evidence, draft stories or prep tasks from your own words." />
        {adding && (
          <Section title="Record feedback">
            <FeedbackForm
              jobs={jobs}
              defaultJobId={jobId || null}
              onSaved={() => {
                setAdding(false);
                mutate();
              }}
              onCancel={() => setAdding(false)}
            />
          </Section>
        )}
        {isLoading && <LoadingState />}
        {!!error && <ErrorState error={error} onRetry={() => mutate()} />}
        {data && !data.feedback.length && !adding && <EmptyState title="No feedback recorded" description="After an interview, record the questions, the employer's words and your reflection." action={<Button onClick={() => setAdding(true)}>Record feedback</Button>} />}
        {data?.feedback.map((f) => <FeedbackCard key={`${f.id}-${f.updatedAt}`} f={f} jobs={jobs} aiConfigured={aiConfigured} onChanged={() => mutate()} />)}
      </div>
    </div>
  );
}
