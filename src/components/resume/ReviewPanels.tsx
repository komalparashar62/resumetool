"use client";
import { useState } from "react";
import type { ClaimReviewResult, RecruiterPerspective } from "@/lib/resume/types";
import type { KeywordCoverage } from "@/lib/db/schema";
import { api, errorMessage } from "@/lib/client/api";
import { Badge, Button, Checkbox, EmptyState, ErrorState, FixtureLabel, Notice, formatDate, toast } from "@/components/ui";
import { WarningsList } from "./shared";

const VERDICT_TONE = { supported: "green", partial: "amber", unsupported: "red" } as const;

export function ClaimReviewPanel({ versionId, review, onDone, onSelectEntry }: { versionId: string; review: ClaimReviewResult | null; onDone: () => void; onSelectEntry: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/resumes/${versionId}/claims`, { method: "POST" });
      toast("Claim review updated");
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
      onDone();
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={run} loading={busy}>
          {review ? "Re-run claim review" : "Run claim review"}
        </Button>
        {review && <span className="text-sm text-slate-600">Last run {formatDate(review.reviewedAt, true)}</span>}
        {review?.ai?.isFixture && <FixtureLabel isFixture />}
      </div>
      {err != null && <ErrorState error={err} onRetry={run} title="Claim review failed (deterministic results, if any, are kept)" />}
      {!review ? (
        <p className="text-sm text-slate-600">Checks every claim against your approved evidence: deterministic checks always run; an AI reviewer adds verdicts when a provider is configured.</p>
      ) : (
        <>
          {review.blocking ? <Notice tone="red">Blocking issues found — validated export is blocked until they are fixed.</Notice> : <Notice tone="green">No blocking claim issues.</Notice>}
          {review.aiUnavailableReason && <Notice tone="amber">{review.aiUnavailableReason}</Notice>}
          <div>
            <h3 className="mb-1 text-sm font-medium text-slate-800">Deterministic checks</h3>
            <WarningsList warnings={review.deterministic} onSelectEntry={onSelectEntry} />
          </div>
          {review.ai && (
            <div>
              <h3 className="mb-1 text-sm font-medium text-slate-800">AI claim verdicts</h3>
              <ul className="space-y-1.5 text-sm">
                {review.ai.claims.map((c, i) => (
                  <li key={i} className="flex flex-wrap items-start gap-2">
                    <Badge tone={VERDICT_TONE[c.verdict]}>{c.verdict}</Badge>
                    <span className="text-slate-800">{c.text}</span>
                    <span className="text-slate-600">— {c.reason}</span>
                    {c.entryId && (
                      <button type="button" className="text-xs text-indigo-700 underline" onClick={() => onSelectEntry(c.entryId!)}>
                        Show entry
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              {review.ai.conflicts.length > 0 && (
                <>
                  <h4 className="mt-2 text-sm font-medium">Conflicts</h4>
                  <ul className="list-disc pl-5 text-sm">{review.ai.conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul>
                </>
              )}
              {review.ai.blockingErrors.length > 0 && (
                <>
                  <h4 className="mt-2 text-sm font-medium">Blocking errors</h4>
                  <ul className="list-disc pl-5 text-sm text-red-800">{review.ai.blockingErrors.map((c, i) => <li key={i}>{c}</li>)}</ul>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface ReviewRow {
  id: string;
  perspectives: RecruiterPerspective[];
  appliedSuggestionIds: string[];
  model: string | null;
  createdAt: string;
}

export function RecruiterReviewPanel({ versionId, reviews, aiConfigured, readOnly, onApplied, onDone }: { versionId: string; reviews: ReviewRow[]; aiConfigured: boolean; readOnly: boolean; onApplied: (newVersionId: string) => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [applying, setApplying] = useState(false);
  const [rejected, setRejected] = useState<{ id: string; reason: string }[]>([]);
  const latest = reviews[0];
  const run = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/resumes/${versionId}/recruiter`, { method: "POST" });
      setSelected([]);
      setRejected([]);
      onDone();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!latest) return;
    setApplying(true);
    setErr(null);
    try {
      const r = await api<{ version: { id: string }; applied: string[]; rejected: { id: string; reason: string }[] }>(`/api/resumes/${versionId}/reviews/${latest.id}/apply`, { body: { suggestionIds: selected } });
      setRejected(r.rejected);
      toast(`Applied ${r.applied.length} suggestion(s) as a new draft version`);
      setSelected([]);
      onApplied(r.version.id);
    } catch (e) {
      setErr(e);
      const details = (e as { details?: { rejected?: { id: string; reason: string }[] } }).details;
      if (details?.rejected) setRejected(details.rejected);
    } finally {
      setApplying(false);
    }
  };
  return (
    <div className="space-y-3">
      <Notice tone="neutral">Simulated reviewer perspectives based only on your resume and the analysed job requirements. No employer has reviewed this resume, and nothing changes unless you approve a suggestion.</Notice>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={run} loading={busy} disabled={!aiConfigured}>
          {latest ? "Run a new review" : "Run recruiter review"}
        </Button>
        {!aiConfigured && <span className="text-sm text-slate-600">AI provider not configured — the ATS perspective is available under Checks.</span>}
        {latest?.model === "test-fixture" && <FixtureLabel isFixture />}
      </div>
      {err != null && <ErrorState error={err} />}
      {!latest ? (
        <EmptyState title="No recruiter review yet" description="Run a review to see HR screening, hiring manager, seniority and ATS perspectives with suggested edits." />
      ) : (
        <>
          <p className="text-sm text-slate-600">Review from {formatDate(latest.createdAt, true)}.</p>
          {latest.perspectives.map((p) => (
            <section key={p.key} className="rounded-md border border-slate-200 p-3" aria-label={p.label}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{p.label}</h3>
                <Badge tone={p.confidence === "deterministic" ? "blue" : "neutral"}>Confidence: {p.confidence}</Badge>
              </div>
              <div className="mt-2 grid gap-3 text-sm md:grid-cols-2">
                <ListBlock title="Strengths" items={p.strengths} />
                <ListBlock title="Concerns" items={p.concerns} />
                <ListBlock title="Questions a reviewer may ask" items={p.questions} />
                <ListBlock title="Evidence gaps" items={p.evidenceGaps} />
              </div>
              {p.edits.length > 0 && (
                <div className="mt-2">
                  <h4 className="text-sm font-medium text-slate-800">Suggested edits</h4>
                  <ul className="mt-1 space-y-2">
                    {p.edits.map((e) => {
                      const applied = latest.appliedSuggestionIds.includes(e.id);
                      const disabled = readOnly || applied || !!e.blockedReason || !e.entryId;
                      return (
                        <li key={e.id} className="rounded border border-slate-100 bg-slate-50 p-2 text-sm">
                          <Checkbox
                            label={<span className="font-medium">Approve this edit</span>}
                            checked={selected.includes(e.id)}
                            disabled={disabled}
                            onChange={(v) => setSelected((s) => (v ? [...s, e.id] : s.filter((x) => x !== e.id)))}
                          />
                          {e.originalText && (
                            <p className="mt-1">
                              <span className="text-xs text-slate-500">Current:</span> {e.originalText}
                            </p>
                          )}
                          <p className="mt-0.5">
                            <span className="text-xs text-slate-500">Suggested:</span> {e.suggestedText}
                          </p>
                          <p className="mt-0.5 text-slate-600">{e.rationale}</p>
                          {applied && <Badge tone="green">Applied</Badge>}
                          {e.blockedReason && <p className="mt-1 text-red-800">Cannot apply: {e.blockedReason}</p>}
                          {!e.entryId && <p className="mt-1 text-slate-600">General advice — edit the resume manually.</p>}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {p.key === "ats" && p.checks && p.checks.length > 0 && <p className="mt-2 text-xs text-slate-600">{p.checks.filter((c) => c.status === "pass").length} of {p.checks.length} format checks pass.</p>}
            </section>
          ))}
          {rejected.length > 0 && (
            <Notice tone="amber" title="Some suggestions were not applied">
              <ul className="list-disc pl-5">{rejected.map((r) => <li key={r.id}>{r.reason}</li>)}</ul>
            </Notice>
          )}
          <Button variant="primary" onClick={apply} loading={applying} disabled={!selected.length || readOnly}>
            Apply {selected.length || ""} approved edit{selected.length === 1 ? "" : "s"} as a new draft
          </Button>
        </>
      )}
    </div>
  );
}

function ListBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h4 className="text-xs font-medium uppercase text-slate-500">{title}</h4>
      {items.length ? <ul className="mt-0.5 list-disc pl-5">{items.map((s, i) => <li key={i}>{s}</li>)}</ul> : <p className="text-slate-500">None</p>}
    </div>
  );
}

export function KeywordPanel({ coverage }: { coverage: KeywordCoverage | null }) {
  if (!coverage) return <p className="text-sm text-slate-600">Keyword coverage needs a job with analysed requirements. Base resumes have no target job.</p>;
  if (!coverage.total) return <p className="text-sm text-slate-600">No keyword-type requirements (skills, tools, domains, qualifications) were found in the job analysis.</p>;
  return (
    <div className="space-y-2 text-sm">
      <p>
        <span className="text-lg font-semibold">{coverage.percent ?? 0}%</span> keyword coverage — {coverage.matched} of {coverage.total} terms (mandatory {coverage.mandatory.matched}/{coverage.mandatory.total}, preferred {coverage.preferred.matched}/{coverage.preferred.total}).
      </p>
      <p className="text-slate-600">Keyword coverage is separate from job fit. Only add a missing term where your approved evidence genuinely supports it.</p>
      <ul className="flex flex-wrap gap-1.5">
        {coverage.terms.map((t) => (
          <li key={t.term}>
            <Badge tone={t.inResume ? "green" : t.mandatoryState === "mandatory" ? "red" : "amber"}>
              {t.term} — {t.inResume ? "in resume" : "missing"} ({t.mandatoryState})
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function useAsync() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(key);
    try {
      return await fn();
    } catch (e) {
      toast(errorMessage(e), "red");
      return undefined;
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}
