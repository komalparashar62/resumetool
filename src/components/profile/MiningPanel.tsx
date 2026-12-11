"use client";
import React, { useState } from "react";
import Link from "next/link";
import { ApprovalBadge, Badge, Button, Dialog, EmptyState, ErrorState, Field, FixtureLabel, Input, KeyValue, LoadingState, Notice, Section, Select, Textarea, toast } from "@/components/ui";
import { api, ApiError, errorMessage, useApi } from "@/lib/client/api";
import { STAGE_OPTIONS } from "./fields";
import { RecordForm, useLinkOptions } from "./RecordForm";
import { changeStatus } from "./RecordActions";

export type MiningTargetRef = { targetType: "requirement" | "project" | "experience"; targetId: string };

const STATE_LABEL: Record<string, { label: string; tone: "neutral" | "green" | "amber" | "blue" }> = {
  unanswered: { label: "Open", tone: "blue" },
  answered: { label: "Answered", tone: "green" },
  unknown: { label: "Unknown", tone: "neutral" },
  not_measured: { label: "Not measured", tone: "amber" },
  skipped: { label: "Skipped", tone: "neutral" },
};
const GAP_LABEL: Record<string, string> = { missing_skill: "Gap: missing skill/experience", missing_documentation: "Gap: missing documentation/data", unknown: "Gap type unclear" };

function TargetPicker({ onPick }: { onPick: (t: MiningTargetRef) => void }) {
  const links = useLinkOptions();
  const [value, setValue] = useState("");
  const options = [
    { value: "", label: "Choose a project or role…" },
    ...links.projects.map((p) => ({ value: `project:${p.id}`, label: `Project: ${p.name}` })),
    ...links.experiences.map((e) => ({ value: `experience:${e.id}`, label: `Role: ${e.title} — ${e.employer}` })),
  ];
  return (
    <Section title="What should we dig into?" description="Pick a project or role. To mine evidence for a job requirement, open a saved job's JD Analysis tab and follow the evidence-mining link on that requirement.">
      {links.projects.length + links.experiences.length === 0 ? (
        <EmptyState title="No projects or roles yet" description="Add a project or experience first (they can still be drafts)." />
      ) : (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Target" className="min-w-[280px] flex-1">
            {(id) => <Select id={id} value={value} onChange={(e) => setValue(e.target.value)} options={options} />}
          </Field>
          <Button
            variant="primary"
            disabled={!value}
            onClick={() => {
              const [targetType, targetId] = value.split(":");
              onPick({ targetType: targetType as MiningTargetRef["targetType"], targetId });
            }}
          >
            Start
          </Button>
        </div>
      )}
    </Section>
  );
}

function EvidenceFromAnswer({ q, last, defaultClaim, onCreated, onClose }: { q: any; last: any; defaultClaim: string; onCreated: () => void; onClose: () => void }) {
  const [claim, setClaim] = useState(defaultClaim);
  const [contribution, setContribution] = useState<string>(last?.contribution ?? "unknown");
  const [metricName, setMetricName] = useState(last?.metric?.name ?? "");
  const [metricValue, setMetricValue] = useState(last?.metric?.value ?? "");
  const [metricUnit, setMetricUnit] = useState(last?.metric?.unit ?? "");
  const [outcomeStage, setOutcomeStage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/mining/questions/${q.id}/evidence`, {
        body: { claim, contribution, metricName: metricName || null, metricValue: metricValue || null, metricUnit: metricUnit || null, outcomeStage: outcomeStage || null, supportingNote: `From experience mining: ${q.question}` },
      });
      toast("Draft evidence created — approve it when you are sure it is accurate");
      onCreated();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <Notice tone="blue">This creates a <strong>draft</strong>. It will not be used in resumes or applications until you approve it.</Notice>
      <Field label="Claim" required hint="Edit freely — keep only what you can support.">
        {(id) => <Textarea id={id} value={claim} onChange={(e) => setClaim(e.target.value)} />}
      </Field>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label="Contribution">{(id) => <Select id={id} value={contribution} onChange={(e) => setContribution(e.target.value)} options={[{ value: "unknown", label: "Unknown" }, { value: "individual", label: "Individual (my own work)" }, { value: "team", label: "Team achievement" }]} />}</Field>
        <Field label="Outcome stage this claims">{(id) => <Select id={id} value={outcomeStage} onChange={(e) => setOutcomeStage(e.target.value)} options={STAGE_OPTIONS} />}</Field>
        <Field label="Metric name">{(id) => <Input id={id} value={metricName} onChange={(e) => setMetricName(e.target.value)} />}</Field>
        <Field label="Exact metric value" hint="Only if measured. Leave blank otherwise.">
          {(id) => <Input id={id} value={metricValue} onChange={(e) => setMetricValue(e.target.value)} />}
        </Field>
        <Field label="Unit">{(id) => <Input id={id} value={metricUnit} onChange={(e) => setMetricUnit(e.target.value)} />}</Field>
      </div>
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={busy} disabled={!claim.trim()}>
          Save draft evidence
        </Button>
      </div>
    </div>
  );
}

function QuestionCard({ q, onChanged, evidenceById }: { q: any; onChanged: () => void; evidenceById: Map<string, any> }) {
  const [answer, setAnswer] = useState(q.answer ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const st = STATE_LABEL[q.answerState] ?? STATE_LABEL.unanswered;
  const open = q.answerState === "unanswered" || q.answerState === "skipped";
  const [editingAnswer, setEditingAnswer] = useState(false);
  const draft = q.draftEvidenceId ? evidenceById.get(q.draftEvidenceId) : null;
  const submit = async (state: "answered" | "unknown" | "not_measured" | "skipped") => {
    setBusy(state);
    try {
      const r = await api(`/api/mining/questions/${q.id}/answer`, { body: { state, answer: state === "answered" ? answer : null } });
      setLast(r);
      setEditingAnswer(false);
      if (r.ai === "not_configured") toast("Answer saved. AI phrasing is unavailable — write the evidence yourself.", "neutral");
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  return (
    <li className="rounded-md border border-slate-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="violet">{q.focus ?? "general"}</Badge>
        <Badge tone={st.tone}>{st.label}</Badge>
        {q.gapType && <Badge tone={q.gapType === "missing_skill" ? "red" : "amber"}>{GAP_LABEL[q.gapType]}</Badge>}
      </div>
      <p className="mt-2 text-sm font-medium text-slate-900">{q.question}</p>
      {open || editingAnswer ? (
        <div className="mt-2 flex flex-col gap-2">
          <Field label="Your answer" hint="Be specific. Say “I” for your own work and “we” for team work. Leave numbers out unless you know them.">
            {(id) => <Textarea id={id} value={answer} onChange={(e) => setAnswer(e.target.value)} />}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => submit("answered")} disabled={!answer.trim()} loading={busy === "answered"}>
              Save answer
            </Button>
            <Button onClick={() => submit("unknown")} loading={busy === "unknown"}>
              Unknown
            </Button>
            <Button onClick={() => submit("not_measured")} loading={busy === "not_measured"}>
              Not measured
            </Button>
            <Button variant="ghost" onClick={() => submit("skipped")} loading={busy === "skipped"}>
              Skip
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-2 text-sm">
          {q.answer && <p className="whitespace-pre-wrap text-slate-700">“{q.answer}”</p>}
          <Button variant="ghost" className="mt-1" onClick={() => setEditingAnswer(true)}>
            Change answer
          </Button>
        </div>
      )}
      {q.answerState === "answered" && (
        <div className="mt-3 flex flex-col gap-2">
          {last?.ai === "failed" && <Notice tone="red">AI phrasing failed: {last.aiError}. You can still write the evidence yourself.</Notice>}
          {q.suggestedPhrasing ? (
            <div className="rounded-md bg-slate-50 p-2 text-sm">
              <p className="text-xs font-medium text-slate-600">
                Suggested phrasing (uses only your answer) <FixtureLabel isFixture={last?.isFixture} />
              </p>
              <p className="mt-1 text-slate-900">{q.suggestedPhrasing}</p>
            </div>
          ) : (
            q.gapType !== "missing_skill" && <p className="text-xs text-slate-600">No suggestion available — write the claim in your own words.</p>
          )}
          {last?.flags?.length > 0 && (
            <Notice tone="amber" title="Removed from the suggestion">
              <ul className="list-disc pl-5">
                {last.flags.map((f: string, i: number) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </Notice>
          )}
          {q.gapType === "missing_skill" && <Notice tone="neutral">This looks like a skill or experience gap rather than missing documentation. Consider it in Career Growth instead of claiming it.</Notice>}
          {draft ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              Draft evidence: <span className="font-medium">{draft.claim}</span> <ApprovalBadge status={draft.status} />
              {draft.status === "draft" && (
                <Button
                  variant="primary"
                  onClick={async () => {
                    await changeStatus([{ type: "evidence", id: draft.id }], "approve");
                    onChanged();
                  }}
                >
                  Approve evidence
                </Button>
              )}
            </div>
          ) : (
            q.gapType !== "missing_skill" && (
              <div>
                <Button onClick={() => setCreating(true)}>Create draft evidence</Button>
              </div>
            )
          )}
        </div>
      )}
      <Dialog open={creating} onClose={() => setCreating(false)} title="Create draft evidence" wide>
        {creating && (
          <EvidenceFromAnswer
            q={q}
            last={last}
            defaultClaim={(q.suggestedPhrasing ?? q.answer ?? "").replace(/\[(number|quantity) removed[^\]]*\]/g, "").replace(/\s{2,}/g, " ").trim()}
            onClose={() => setCreating(false)}
            onCreated={() => {
              setCreating(false);
              onChanged();
            }}
          />
        )}
      </Dialog>
    </li>
  );
}

/** Experience mining (FR-03): focused questions → answers → guarded phrasing → draft evidence → explicit approval. */
export function MiningPanel({ initialTarget }: { initialTarget?: MiningTargetRef | null }) {
  const [target, setTarget] = useState<MiningTargetRef | null>(initialTarget ?? null);
  const qs = target ? `targetType=${target.targetType}&targetId=${encodeURIComponent(target.targetId)}` : "";
  const t = useApi<{ target: any }>(target ? `/api/mining/target?${qs}` : null);
  const questions = useApi<{ questions: any[] }>(target ? `/api/mining/questions?${qs}` : null);
  const evidence = useApi<{ items: any[] }>(target ? "/api/evidence" : null);
  const links = useLinkOptions(!!target);
  const [busy, setBusy] = useState(false);
  const [genError, setGenError] = useState<unknown>(null);
  const [genInfo, setGenInfo] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [isFixture, setIsFixture] = useState(false);

  if (!target) return <TargetPicker onPick={setTarget} />;
  if (t.isLoading) return <LoadingState label="Loading target…" />;
  if (t.error) return <ErrorState error={t.error} title="Could not load this target" onRetry={() => t.mutate()} />;
  const info = t.data!.target;
  const evidenceById = new Map((evidence.data?.items ?? []).map((e) => [e.id, e]));
  const list = questions.data?.questions ?? [];
  const generate = async () => {
    setBusy(true);
    setGenError(null);
    setGenInfo(null);
    try {
      const r = await api<{ created: number; skippedDuplicates: number; isFixture: boolean }>("/api/mining/questions", { body: target });
      setIsFixture(r.isFixture);
      setGenInfo(r.created ? `${r.created} new question(s) added.` : "No new questions — every focus area for this target has already been asked. Answered questions are never repeated.");
      questions.mutate();
    } catch (e) {
      setGenError(e);
    } finally {
      setBusy(false);
    }
  };
  const refresh = () => {
    questions.mutate();
    evidence.mutate();
  };
  const notConfigured = genError instanceof ApiError && genError.code === "provider_not_configured";
  const defaults = info.defaultParent.parentId ? { parentType: info.defaultParent.parentType, parentId: info.defaultParent.parentId } : {};

  return (
    <div className="flex flex-col gap-4">
      <Section
        title={info.label}
        actions={
          <>
            {!initialTarget && <Button onClick={() => setTarget(null)}>Change target</Button>}
            {info.job && <Link className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50" href={`/jobs/${info.job.id}/analysis`}>Back to job analysis</Link>}
          </>
        }
      >
        <KeyValue items={info.details.filter((d: any) => d.value).map((d: any) => ({ label: d.label, value: d.value }))} />
      </Section>
      <Section
        title="Focused questions"
        description="Questions cover ownership, scope, outcome, baseline and challenges. Answer, mark Unknown / Not measured, or skip. Answers become draft evidence only when you choose."
        actions={
          <>
            <FixtureLabel isFixture={isFixture} />
            <Button variant="primary" onClick={generate} loading={busy}>
              {list.length ? "Ask more questions" : "Generate questions"}
            </Button>
            <Button onClick={() => setManual(true)}>Write evidence manually</Button>
          </>
        }
      >
        {notConfigured ? (
          <Notice tone="amber" title="AI questions unavailable">
            No AI provider is configured. You can still write evidence for this target manually — use “Write evidence manually”. Consider: what you personally owned, the scope, the outcome, the baseline before, and the hardest challenge.
          </Notice>
        ) : genError ? (
          <ErrorState error={genError} onRetry={generate} />
        ) : null}
        {genInfo && <p className="mb-2 text-sm text-slate-600" role="status">{genInfo}</p>}
        {questions.isLoading ? (
          <LoadingState />
        ) : questions.error ? (
          <ErrorState error={questions.error} onRetry={() => questions.mutate()} />
        ) : list.length === 0 ? (
          <EmptyState title="No questions yet" description="Generate focused questions, or write evidence manually." />
        ) : (
          <ul className="flex flex-col gap-3">
            {list.map((q) => (
              <QuestionCard key={q.id} q={q} onChanged={refresh} evidenceById={evidenceById} />
            ))}
          </ul>
        )}
      </Section>
      <Dialog open={manual} onClose={() => setManual(false)} title="Write evidence" wide>
        {manual && (
          <RecordForm
            type="evidence"
            links={links}
            defaults={defaults}
            onCancel={() => setManual(false)}
            onSaved={() => {
              setManual(false);
              evidence.mutate();
              toast("Draft evidence saved — approve it in the Evidence tab or Review");
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
