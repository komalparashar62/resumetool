"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Section, Select, formatDate } from "@/components/ui";
import { DIFFICULTIES, ROUNDS } from "@/lib/mock/rubric";
import { ActionError, ProviderNotice, jobLabel, type JobOption } from "@/components/outreach/common";
import { SessionView } from "./SessionView";

const ROUND_LABEL: Record<string, string> = { recruiter_screen: "Recruiter screen", hiring_manager: "Hiring manager", product_sense: "Product sense", execution: "Execution", analytical: "Analytical / metrics", technical: "Technical", behavioural: "Behavioural", case: "Case", final: "Final round" };

export function PracticeStudio({ jobs, aiConfigured }: { jobs: JobOption[]; aiConfigured: boolean }) {
  const { data, error, isLoading, mutate } = useApi<{ sessions: any[] }>("/api/mock-interviews");
  const [role, setRole] = useState("");
  const [round, setRound] = useState<string>("behavioural");
  const [difficulty, setDifficulty] = useState<string>("medium");
  const [total, setTotal] = useState("5");
  const [jobId, setJobId] = useState("");
  const [companyFocus, setCompanyFocus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [startError, setStartError] = useState<unknown>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setStartError(null);
    try {
      const r = await api<any>("/api/mock-interviews", { body: { role, round, difficulty, totalQuestions: Number(total), jobId: jobId || null, companyFocus } });
      if (aiConfigured) {
        try {
          await api(`/api/mock-interviews/${r.session.id}/next`, { body: {} });
        } catch (e) {
          setStartError(e); // session exists; the user can retry or add their own question
        }
      }
      setSelected(r.session.id);
      mutate();
    } catch (e) {
      setStartError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Mock interviews" description="Text-based practice, one question at a time, with rubric feedback on relevance, structure, reasoning, clarity, evidence and product thinking. Pause and resume any time." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          <Section title="New session">
            <div className="space-y-3">
              <ProviderNotice configured={aiConfigured} manual="You can still practise: add your own questions, answer them, and score each answer with the self-review rubric." />
              <Field label="Role" required>{(id) => <Input id={id} value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Senior Product Manager" />}</Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Round">{(id) => <Select id={id} value={round} onChange={(e) => setRound(e.target.value)} options={ROUNDS.map((r) => ({ value: r, label: ROUND_LABEL[r] }))} />}</Field>
                <Field label="Difficulty">{(id) => <Select id={id} value={difficulty} onChange={(e) => setDifficulty(e.target.value)} options={DIFFICULTIES.map((d) => ({ value: d, label: d[0].toUpperCase() + d.slice(1) }))} />}</Field>
                <Field label="Questions">{(id) => <Input id={id} type="number" min={1} max={15} value={total} onChange={(e) => setTotal(e.target.value)} />}</Field>
              </div>
              <Field label="Saved job (optional)">
                {(id) => (
                  <Select
                    id={id}
                    value={jobId}
                    onChange={(e) => {
                      setJobId(e.target.value);
                      const j = jobs.find((x) => x.id === e.target.value);
                      if (j && !role) setRole(j.title);
                      if (!e.target.value) setCompanyFocus(false);
                    }}
                    options={[{ value: "", label: "No job" }, ...jobs.map((j) => ({ value: j.id, label: jobLabel(j) }))]}
                  />
                )}
              </Field>
              <Checkbox label="Company focus (uses your latest saved research for this job, if any)" checked={companyFocus} onChange={setCompanyFocus} disabled={!jobId} />
              <Button variant="primary" onClick={start} loading={busy} disabled={!role.trim() || Number(total) < 1 || Number(total) > 15}>
                Start session
              </Button>
              <ActionError error={startError} manual="The session was created. Open it and add your own question to continue without AI." />
            </div>
          </Section>
          <Section title="Your sessions">
            {isLoading && <LoadingState />}
            {!!error && <ErrorState error={error} onRetry={() => mutate()} />}
            {data && !data.sessions.length && <EmptyState title="No sessions yet" description="Start a session to practise." />}
            {data && data.sessions.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {data.sessions.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <div>
                      <p className="font-medium text-slate-900">
                        {s.role} · {ROUND_LABEL[s.round] ?? s.round}
                      </p>
                      <p className="text-xs text-slate-500">
                        {s.answeredCount}/{s.totalQuestions} answered · {s.difficulty} · {formatDate(s.updatedAt)}
                        {s.job ? ` · ${jobLabel(s.job)}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={s.status === "completed" ? "green" : s.status === "paused" ? "amber" : "blue"}>{s.status}</Badge>
                      <Button onClick={() => setSelected(s.id)} variant={selected === s.id ? "primary" : "secondary"}>
                        {s.status === "completed" ? "Review" : s.status === "paused" ? "Resume" : "Open"}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div>
          {selected ? (
            <SessionView
              key={selected}
              id={selected}
              aiConfigured={aiConfigured}
              onChanged={() => mutate()}
              onDeleted={() => {
                setSelected(null);
                mutate();
              }}
            />
          ) : (
            <EmptyState title="No session open" description="Start a new session or resume a saved one." />
          )}
        </div>
      </div>
    </div>
  );
}
