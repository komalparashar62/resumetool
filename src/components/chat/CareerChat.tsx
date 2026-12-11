"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, FixtureLabel, Input, LoadingState, Notice, PageHeader, Select, Textarea, cx, formatDate, toast } from "@/components/ui";
import { GrowthNav } from "@/components/growth/GrowthNav";

interface Thread {
  id: string;
  title: string;
  jobId: string | null;
  jobTitle: string | null;
  companyName: string | null;
  updatedAt: string;
}
interface Citation {
  type: string;
  id: string;
  label: string;
  url: string | null;
}
interface Proposal {
  id: string;
  type: "evidence_draft" | "story_draft" | "preference_note";
  payload: Record<string, any>;
  status: "pending" | "accepted" | "rejected";
}
interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  proposedUpdates: Proposal[];
  isFixture: boolean;
  model: string | null;
  promptVersion: string | null;
  createdAt: string;
}
interface ThreadResponse {
  thread: Thread;
  messages: Message[];
}
interface ContextResponse {
  jobs: { id: string; title: string; companyName: string | null }[];
  approvedEvidence: number;
  approvedStories: number;
  feedback: number;
  ai: { configured: boolean; isFixture: boolean };
}

const CITE_LABEL: Record<string, string> = { evidence: "Evidence", story: "Story", job: "Job", requirement: "Requirement", feedback: "Feedback", source: "Source" };
const PROPOSAL_LABEL: Record<string, string> = { evidence_draft: "Draft evidence", story_draft: "Draft STAR story", preference_note: "Preference note" };

function CitationChip({ c, jobId }: { c: Citation; jobId: string | null }) {
  const text = (
    <>
      <span className="font-semibold">{CITE_LABEL[c.type] ?? c.type}:</span> {c.label}
    </>
  );
  const cls = "inline-flex max-w-full items-center gap-1 truncate rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-800 ring-1 ring-inset ring-slate-300";
  if (c.type === "job") return <Link className={cx(cls, "underline")} href={`/jobs/${c.id}`}>{text}</Link>;
  if (c.type === "requirement" && jobId) return <Link className={cx(cls, "underline")} href={`/jobs/${jobId}`}>{text}</Link>;
  if (c.type === "source" && c.url)
    return (
      <a className={cx(cls, "underline")} href={c.url} target="_blank" rel="noopener noreferrer nofollow">
        {text}
      </a>
    );
  if (c.type === "evidence" || c.type === "story") return <Link className={cx(cls, "underline")} href={c.type === "story" ? "/profile?tab=stories" : "/profile"}>{text}</Link>;
  return <span className={cls}>{text}</span>;
}

function ProposalCard({ p, onReview, onReject }: { p: Proposal; onReview: () => void; onReject: () => void }) {
  const preview = p.type === "evidence_draft" ? p.payload.claim : p.type === "story_draft" ? p.payload.title : p.payload.note;
  return (
    <div className="mt-2 rounded-md border border-dashed border-indigo-300 bg-indigo-50/40 p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="violet">Proposed: {PROPOSAL_LABEL[p.type]}</Badge>
        {p.status !== "pending" && <Badge tone={p.status === "accepted" ? "green" : "neutral"}>{p.status === "accepted" ? (p.type === "preference_note" ? "Saved as note" : "Saved as draft — review in Career profile") : "Rejected"}</Badge>}
      </div>
      <p className="mt-1 text-slate-800">{preview}</p>
      {p.status === "pending" && (
        <div className="mt-1 flex gap-2">
          <Button variant="primary" onClick={onReview}>
            Review & save as draft
          </Button>
          <Button variant="ghost" onClick={onReject}>
            Reject
          </Button>
        </div>
      )}
      {p.status === "accepted" && p.payload.createdType && (
        <p className="mt-1 text-xs text-slate-600">
          Created a draft {p.payload.createdType}. It is not used anywhere until you review and approve it in{" "}
          <Link className="underline" href={p.payload.createdType === "story" ? "/profile?tab=stories" : "/profile"}>
            Career profile
          </Link>
          .
        </p>
      )}
    </div>
  );
}

function ThreadView({ threadId, ctx, onChanged, onDeleted }: { threadId: string; ctx: ContextResponse | undefined; onChanged: () => void; onDeleted: () => void }) {
  const { data, error, isLoading, mutate } = useApi<ThreadResponse>(`/api/career-chat/${threadId}`);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<unknown>(null);
  const [review, setReview] = useState<{ messageId: string; p: Proposal; payload: Record<string, any> } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, and an effect must not return one.
    endRef.current?.scrollIntoView({ block: "end" });
  }, [data?.messages.length]);

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const t = data.thread;

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    setSendError(null);
    try {
      const r = await api<ThreadResponse>(`/api/career-chat/${threadId}/messages`, { method: "POST", body: { content: text } });
      mutate(r, { revalidate: false });
      setText("");
      onChanged();
    } catch (e) {
      setSendError(e);
      mutate();
    } finally {
      setSending(false);
    }
  };
  const decide = async (messageId: string, p: Proposal, decision: "accept" | "reject", payload?: Record<string, any>) => {
    try {
      await api(`/api/career-chat/${threadId}/proposals`, { method: "POST", body: { messageId, proposalId: p.id, decision, payload } });
      toast(decision === "accept" ? (p.type === "preference_note" ? "Note saved" : "Draft created — review it in Career profile") : "Proposal rejected");
      setReview(null);
      mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    }
  };

  return (
    <div className="flex min-h-[60vh] flex-col rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-slate-200 p-3">
        <div>
          <h2 className="text-base font-semibold">{t.title}</h2>
          <p className="text-xs text-slate-600">
            Context: approved profile ({ctx?.approvedEvidence ?? "?"} evidence, {ctx?.approvedStories ?? "?"} stories){t.jobId ? `, saved job “${t.jobTitle}${t.companyName ? ` — ${t.companyName}` : ""}” (requirements, latest analysis, research sources)` : ""}, interview feedback. Drafts are never used.
          </p>
        </div>
        <div className="flex items-end gap-2">
          <Field label="Scope to saved job">
            {(id) => (
              <Select
                id={id}
                value={t.jobId ?? ""}
                onChange={async (e) => {
                  try {
                    await api(`/api/career-chat/${threadId}`, { method: "PATCH", body: { jobId: e.target.value || null } });
                    mutate();
                    onChanged();
                  } catch (err) {
                    toast(errorMessage(err), "red");
                  }
                }}
                options={[{ value: "", label: "No specific job" }, ...(ctx?.jobs ?? []).map((j) => ({ value: j.id, label: `${j.title}${j.companyName ? ` — ${j.companyName}` : ""}` }))]}
              />
            )}
          </Field>
          <Button variant="ghost" onClick={() => setDeleting(true)}>
            Delete
          </Button>
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-3" aria-live="polite">
        {data.messages.length === 0 && <p className="text-sm text-slate-600">Ask about fit for a saved job, how to frame an achievement, what to prepare, or what your feedback suggests. Answers cite your approved records.</p>}
        {data.messages.map((m) => (
          <div key={m.id} className={cx("max-w-[90%] rounded-lg p-2.5 text-sm", m.role === "user" ? "ml-auto bg-indigo-600 text-white" : "bg-slate-50 ring-1 ring-slate-200")}>
            <p className="sr-only">{m.role === "user" ? "You said" : "Assistant replied"}</p>
            {m.role === "assistant" && m.isFixture && (
              <div className="mb-1">
                <FixtureLabel isFixture />
              </div>
            )}
            <p className="whitespace-pre-wrap">{m.content}</p>
            {m.role === "assistant" && (
              <>
                {m.citations.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1" aria-label="Citations">
                    {m.citations.map((c) => (
                      <CitationChip key={c.type + c.id} c={c} jobId={t.jobId} />
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">No records cited — treat this as general guidance.</p>
                )}
                {m.proposedUpdates.map((p) => (
                  <ProposalCard key={p.id} p={p} onReview={() => setReview({ messageId: m.id, p, payload: { ...p.payload } })} onReject={() => decide(m.id, p, "reject")} />
                ))}
                <p className="mt-1 text-[11px] text-slate-400">
                  {formatDate(m.createdAt, true)}
                  {m.promptVersion ? ` · ${m.promptVersion}` : ""}
                </p>
              </>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <div className="border-t border-slate-200 p-3">
        {!!sendError && (
          <div className="mb-2">
            <ErrorState error={sendError} title="The assistant could not answer" />
            <p className="mt-1 text-xs text-slate-600">
              Your message was saved. Manual alternative: add evidence or stories directly in <Link className="underline" href="/profile">Career profile</Link>, or review the job in <Link className="underline" href="/jobs">Jobs</Link>.
            </p>
          </div>
        )}
        <Field label="Message">
          {(id) => (
            <Textarea
              id={id}
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
              }}
              placeholder="Ask a question… (Ctrl/⌘ + Enter to send)"
            />
          )}
        </Field>
        <div className="mt-2 flex justify-end">
          <Button variant="primary" loading={sending} disabled={!text.trim()} onClick={send}>
            Send
          </Button>
        </div>
      </div>
      <Dialog
        open={!!review}
        onClose={() => setReview(null)}
        title={review ? `Save ${PROPOSAL_LABEL[review.p.type].toLowerCase()}?` : ""}
        footer={
          <>
            <Button onClick={() => setReview(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => review && decide(review.messageId, review.p, "accept", pickPayload(review.p.type, review.payload))}>
              {review?.p.type === "preference_note" ? "Save note" : "Create draft"}
            </Button>
          </>
        }
      >
        {review && (
          <div className="flex flex-col gap-2">
            <Notice tone="blue">
              {review.p.type === "preference_note"
                ? "The note is saved in your assistant notes. Your preferences are not changed automatically — update them in Settings or Career profile if you want."
                : "This creates a DRAFT only. Drafts are never used for generation until you review, complete and approve them in Career profile. Approved facts are not changed."}
            </Notice>
            {review.p.type === "evidence_draft" && (
              <>
                <Field label="Claim">{(id) => <Textarea id={id} value={review.payload.claim ?? ""} onChange={(e) => setReview({ ...review, payload: { ...review.payload, claim: e.target.value } })} />}</Field>
                <Field label="Skills (comma-separated)">
                  {(id) => <Input id={id} value={(review.payload.skillNames ?? []).join(", ")} onChange={(e) => setReview({ ...review, payload: { ...review.payload, skillNames: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } })} />}
                </Field>
              </>
            )}
            {review.p.type === "story_draft" &&
              (["title", "situation", "task", "action", "result"] as const).map((k) => (
                <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
                  {(id) => (k === "title" ? <Input id={id} value={review.payload[k] ?? ""} onChange={(e) => setReview({ ...review, payload: { ...review.payload, [k]: e.target.value } })} /> : <Textarea id={id} rows={2} value={review.payload[k] ?? ""} onChange={(e) => setReview({ ...review, payload: { ...review.payload, [k]: e.target.value } })} />)}
                </Field>
              ))}
            {review.p.type === "preference_note" && <Field label="Note">{(id) => <Textarea id={id} value={review.payload.note ?? ""} onChange={(e) => setReview({ ...review, payload: { ...review.payload, note: e.target.value } })} />}</Field>}
            {review.payload.rationale && <p className="text-xs text-slate-500">Why proposed: {review.payload.rationale}</p>}
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        danger
        title="Delete conversation?"
        confirmLabel="Delete"
        impact={<p>All messages in “{t.title}” will be deleted. Drafts already created from it stay in Career profile.</p>}
        onConfirm={async () => {
          try {
            await api(`/api/career-chat/${threadId}`, { method: "DELETE" });
            setDeleting(false);
            onDeleted();
          } catch (e) {
            toast(errorMessage(e), "red");
          }
        }}
      />
    </div>
  );
}

function pickPayload(type: string, p: Record<string, any>) {
  if (type === "evidence_draft") return { claim: p.claim ?? null, skillNames: p.skillNames ?? [] };
  if (type === "story_draft") return { title: p.title ?? null, situation: p.situation ?? null, task: p.task ?? null, action: p.action ?? null, result: p.result ?? null };
  return { note: p.note ?? null };
}

export function CareerChat() {
  const threads = useApi<{ threads: Thread[] }>("/api/career-chat");
  const ctx = useApi<ContextResponse>("/api/career-chat/context");
  const notes = useApi<{ notes: { messageId: string; threadId: string; note: string; decidedAt: string }[] }>("/api/career-chat/notes");
  const [active, setActive] = useState<string | null>(null);
  const [newJob, setNewJob] = useState("");
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (!active && threads.data?.threads.length) setActive(threads.data.threads[0].id);
  }, [threads.data, active]);

  const create = async () => {
    setCreating(true);
    try {
      const r = await api<{ thread: Thread }>("/api/career-chat", { method: "POST", body: { jobId: newJob || null } });
      await threads.mutate();
      setActive(r.thread.id);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div>
      <PageHeader title="Career assistant" description="Answers grounded in your approved profile, saved job data and interview feedback, with citations. It can propose drafts but never changes approved facts." />
      <GrowthNav />
      {ctx.data && !ctx.data.ai.configured && (
        <div className="mb-3">
          <Notice tone="amber" title="No AI provider configured">
            The assistant needs an AI provider (Settings → Providers). Your conversations are kept; you can still add evidence and stories manually in <Link className="underline" href="/profile">Career profile</Link>.
          </Notice>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <aside className="flex flex-col gap-3">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <Field label="New conversation about">
              {(id) => <Select id={id} value={newJob} onChange={(e) => setNewJob(e.target.value)} options={[{ value: "", label: "My career in general" }, ...(ctx.data?.jobs ?? []).map((j) => ({ value: j.id, label: `${j.title}${j.companyName ? ` — ${j.companyName}` : ""}` }))]} />}
            </Field>
            <Button className="mt-2 w-full" variant="primary" loading={creating} onClick={create}>
              New conversation
            </Button>
          </div>
          {threads.isLoading && <LoadingState />}
          {threads.error && <ErrorState error={threads.error} onRetry={() => threads.mutate()} />}
          {threads.data && (
            <nav aria-label="Conversations">
              <ul className="flex flex-col gap-1">
                {threads.data.threads.map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => setActive(t.id)} aria-current={active === t.id ? "true" : undefined} className={cx("w-full rounded-md px-2 py-1.5 text-left text-sm", active === t.id ? "bg-indigo-50 font-medium text-indigo-800" : "hover:bg-slate-100")}>
                      <span className="block truncate">{t.title}</span>
                      <span className="block truncate text-xs text-slate-500">{t.jobTitle ? `${t.jobTitle}${t.companyName ? ` — ${t.companyName}` : ""}` : "General"} · {formatDate(t.updatedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          {!!notes.data?.notes.length && (
            <details className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
              <summary className="cursor-pointer font-medium">Saved notes ({notes.data.notes.length})</summary>
              <p className="mt-1 text-xs text-slate-500">Not applied to your preferences automatically.</p>
              <ul className="mt-2 list-disc pl-5">
                {notes.data.notes.map((n) => (
                  <li key={n.messageId + n.decidedAt}>{n.note}</li>
                ))}
              </ul>
            </details>
          )}
        </aside>
        <div>
          {active ? (
            <ThreadView
              key={active}
              threadId={active}
              ctx={ctx.data}
              onChanged={() => {
                threads.mutate();
                notes.mutate();
              }}
              onDeleted={() => {
                setActive(null);
                threads.mutate();
              }}
            />
          ) : (
            <EmptyState title="No conversation selected" description="Start a new conversation. Optionally scope it to a saved job so the assistant can use its requirements, analysis and research." />
          )}
        </div>
      </div>
    </div>
  );
}
