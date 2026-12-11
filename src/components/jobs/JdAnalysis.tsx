"use client";
import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, Field, FixtureLabel, Input, LoadingState, Notice, Section, Select, StaleBadge, Table, Textarea, cx, formatDate, toast } from "@/components/ui";
import { ApiError, api, errorMessage } from "@/lib/client/api";
import { buildSegments, type Span } from "@/lib/scoring/spans";
import { CATEGORY_LABEL, ELIG_LABEL, EligBadge, FactList, KIND_LABEL, MANDATORY_LABEL, MATCH_LABEL, MatchBadge, PRIORITY_LABEL, options, pct, type FactRef } from "./shared";
import { useJobWorkspace, type EligibilityView, type MatchRowView, type RequirementRow, type Workspace } from "./workspace";

const PRIORITY_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };
const LEGEND = ["supported", "partial", "none", "unknown", "contradicted"] as const;

export function JdAnalysis({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { data, error, isLoading, mutate } = useJobWorkspace(jobId);
  const [selected, setSelected] = useState<string | null>(null);
  const [filters, setFilters] = useState({ mandatory: "", category: "", match: "", priority: "" });
  const [selection, setSelection] = useState<{ start: number; end: number; text: string } | null>(null);
  const [addOpen, setAddOpen] = useState<null | { start: number | null; end: number | null; text: string }>(null);
  const [versionOpen, setVersionOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const jdRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);

  const raw = data?.jdVersion?.rawText ?? "";
  const analysis = data?.analysis ?? null;
  const currentAnalysis = analysis && data?.jdVersion && analysis.jdVersionId === data.jdVersion.id ? analysis : null;
  const matchByReq = useMemo(() => new Map((currentAnalysis?.matches ?? []).map((m) => [m.requirementId, m])), [currentAnalysis]);
  const reqs = data?.requirements ?? [];
  const segments = useMemo(() => {
    const spans: Span[] = reqs
      .filter((r) => r.spanStart !== null && r.spanEnd !== null && !r.excluded)
      .map((r) => ({ start: r.spanStart!, end: r.spanEnd!, ids: [r.id], priorityKey: (r.mandatoryState === "mandatory" ? 10 : 0) + (PRIORITY_RANK[r.priority] ?? 0), state: matchByReq.get(r.id)?.state ?? "unknown" }));
    return buildSegments(raw, spans);
  }, [raw, reqs, matchByReq]);

  if (error) return <ErrorState error={error} onRetry={() => mutate()} title="Could not load the JD analysis" />;
  if (isLoading || !data) return <LoadingState label="Loading JD analysis…" />;
  if (!data.jdVersion)
    return <EmptyState title="No job description text" description="Add a JD version to analyse this job." action={<Button onClick={() => setVersionOpen(true)}>Add JD version</Button>} />;

  const reqById = new Map(reqs.map((r) => [r.id, r]));
  const filtered = reqs.filter(
    (r) =>
      (!filters.mandatory || r.mandatoryState === filters.mandatory) &&
      (!filters.category || r.category === filters.category) &&
      (!filters.priority || r.priority === filters.priority) &&
      (!filters.match || (filters.match === "not_analysed" ? !matchByReq.get(r.id) : matchByReq.get(r.id)?.state === filters.match)),
  );
  const sel = selected ? reqById.get(selected) : null;

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setActionError(null);
    try {
      await fn();
      toast(ok);
      await mutate();
      router.refresh();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(null);
    }
  };

  const select = (id: string) => {
    setSelected(id);
    setTimeout(() => detailRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 0);
  };
  const onMarkActivate = (ids: string[]) => {
    const i = selected ? ids.indexOf(selected) : -1;
    select(ids[(i + 1) % ids.length]);
  };

  const captureSelection = () => {
    const s = window.getSelection();
    if (!s || s.isCollapsed || !s.rangeCount || !jdRef.current) return setSelection(null);
    const range = s.getRangeAt(0);
    if (!jdRef.current.contains(range.startContainer) || !jdRef.current.contains(range.endContainer)) return setSelection(null);
    const offsetOf = (node: Node, offset: number) => {
      const el = (node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element))?.closest("[data-start]") as HTMLElement | null;
      if (!el) return null;
      return Number(el.dataset.start) + (node.nodeType === Node.TEXT_NODE ? offset : 0);
    };
    const a = offsetOf(range.startContainer, range.startOffset);
    const b = offsetOf(range.endContainer, range.endOffset);
    if (a === null || b === null || b <= a) return setSelection(null);
    const text = raw.slice(a, b);
    if (!text.trim()) return setSelection(null);
    setSelection({ start: a, end: b, text });
  };

  return (
    <div className="space-y-4">
      <h2 className="sr-only">JD analysis</h2>
      {data.ai.isFixture && <FixtureLabel isFixture />}
      {!data.ai.configured && (
        <Notice tone="amber" title="AI provider not configured">
          Automatic extraction and matching are unavailable. You can still select text in the job description to add requirements, classify them, set match states with your approved evidence and recalculate scores deterministically.
        </Notice>
      )}
      {actionError != null && <ErrorState error={actionError} title={actionError instanceof ApiError && actionError.code === "provider_not_configured" ? "AI is not configured — use the manual tools below" : "Action failed"} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" loading={busy === "analyse"} disabled={!!busy} onClick={() => act("analyse", () => api(`/api/jobs/${jobId}/analyse`, { method: "POST", body: {} }), "Matching complete — new analysis version saved")}>
          {analysis ? "Rerun matching" : "Analyse job"}
        </Button>
        <Button loading={busy === "extract"} disabled={!!busy} onClick={() => act("extract", () => api(`/api/jobs/${jobId}/extract`, { method: "POST", body: {} }), "Requirements re-extracted — your corrections were kept")} title="Re-extract requirements from the current JD version. Your corrected and added requirements are kept.">
          {reqs.length ? "Re-extract requirements" : "Extract requirements"}
        </Button>
        <Button loading={busy === "rescore"} disabled={!!busy || !reqs.length} onClick={() => act("rescore", () => api(`/api/jobs/${jobId}/analysis`, { body: { action: "rescore" } }), "Scores recalculated")} title="Recalculate scores from current requirements and match states without AI">
          Recalculate scores
        </Button>
        <Button variant="ghost" onClick={() => setAddOpen({ start: null, end: null, text: "" })}>
          Add requirement
        </Button>
        {analysis && <StaleBadge stale={analysis.stale} />}
        {analysis && (
          <span className="text-xs text-slate-500">
            Analysis v{analysis.version}: fit {analysis.fitScore === null ? "not enough evidence" : pct(analysis.fitScore)}, coverage {pct(analysis.assessmentCoverage)}
          </span>
        )}
      </div>
      {analysis && !currentAnalysis && <Notice tone="amber">The latest analysis was made for an earlier JD version; highlights show requirements of the current version as not analysed. Rerun matching or recalculate scores.</Notice>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section title={`Original job description (v${data.jdVersion.version})`} description="Click a highlight to open its requirement. Select text to add it as a requirement. The original text is shown exactly as saved.">
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs" aria-label="Highlight legend">
            <span className="text-slate-600">Legend:</span>
            {LEGEND.map((s) => (
              <mark key={s} className={cx("hl", `hl-${s}`)}>
                {MATCH_LABEL[s]}
              </mark>
            ))}
            <span className="text-slate-500">(unknown also covers “not analysed yet”)</span>
          </div>
          {selection && (
            <div className="mb-2 flex flex-wrap items-center gap-2 rounded border border-indigo-200 bg-indigo-50 p-2 text-sm">
              <span className="truncate">Selected: “{selection.text.length > 80 ? selection.text.slice(0, 77) + "…" : selection.text}”</span>
              <Button variant="primary" onClick={() => setAddOpen({ start: selection.start, end: selection.end, text: selection.text })}>
                Add as requirement
              </Button>
              <Button variant="ghost" onClick={() => setSelection(null)}>
                Dismiss
              </Button>
            </div>
          )}
          <div ref={jdRef} onMouseUp={captureSelection} onKeyUp={captureSelection} className="max-h-[70vh] overflow-y-auto whitespace-pre-wrap break-words rounded border border-slate-100 bg-slate-50 p-3 text-sm leading-6 text-slate-900">
            {segments.map((s) =>
              s.spans ? (
                <mark
                  key={s.start}
                  data-start={s.start}
                  role="button"
                  tabIndex={0}
                  aria-label={`${s.spans.ids.map((id) => reqById.get(id)?.term).join(", ")} — ${MATCH_LABEL[s.spans.state] ?? s.spans.state}`}
                  title={`${s.spans.ids.map((id) => reqById.get(id)?.term).join(", ")} — ${MATCH_LABEL[s.spans.state] ?? s.spans.state}`}
                  className={cx("hl", `hl-${s.spans.state}`, selected && s.spans.ids.includes(selected) && "hl-active")}
                  onClick={() => onMarkActivate(s.spans!.ids)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onMarkActivate(s.spans!.ids);
                    }
                  }}
                >
                  {s.text}
                </mark>
              ) : (
                <span key={s.start} data-start={s.start}>
                  {s.text}
                </span>
              ),
            )}
          </div>
        </Section>

        <div className="space-y-4">
          <Section title={`Requirements (${filtered.length}/${reqs.length})`}>
            <div className="mb-2 grid grid-cols-2 gap-2">
              <Field label="Mandatory state">{(id) => <Select id={id} value={filters.mandatory} onChange={(e) => setFilters((f) => ({ ...f, mandatory: e.target.value }))} options={options(MANDATORY_LABEL, "All")} />}</Field>
              <Field label="Category">{(id) => <Select id={id} value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))} options={options(CATEGORY_LABEL, "All")} />}</Field>
              <Field label="Match state">{(id) => <Select id={id} value={filters.match} onChange={(e) => setFilters((f) => ({ ...f, match: e.target.value }))} options={[...options(MATCH_LABEL, "All"), { value: "not_analysed", label: "Not analysed" }]} />}</Field>
              <Field label="Priority">{(id) => <Select id={id} value={filters.priority} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))} options={options(PRIORITY_LABEL, "All")} />}</Field>
            </div>
            {!reqs.length ? (
              <EmptyState
                title="No requirements yet"
                description={data.ai.configured ? "Extract requirements with AI, or select text in the job description to add them yourself." : "Select text in the job description and add it as a requirement, or type one."}
                action={<Button onClick={() => setAddOpen({ start: null, end: null, text: "" })}>Add requirement</Button>}
              />
            ) : !filtered.length ? (
              <p className="text-sm text-slate-500">No requirements match these filters.</p>
            ) : (
              <ul className="max-h-[45vh] space-y-1 overflow-y-auto pr-1">
                {filtered.map((r) => {
                  const m = matchByReq.get(r.id);
                  return (
                    <li key={r.id}>
                      <button type="button" onClick={() => select(r.id)} aria-pressed={selected === r.id} className={cx("w-full rounded border px-2 py-1.5 text-left text-sm", selected === r.id ? "border-indigo-400 bg-indigo-50" : "border-slate-200 hover:bg-slate-50", r.excluded && "opacity-60")}>
                        <span className="font-medium text-slate-900">{r.term}</span>
                        <span className="mt-0.5 flex flex-wrap gap-1">
                          <MatchBadge state={m?.state} />
                          <Badge tone={r.mandatoryState === "mandatory" ? "violet" : "neutral"}>{MANDATORY_LABEL[r.mandatoryState]}</Badge>
                          <Badge>{CATEGORY_LABEL[r.category] ?? r.category}</Badge>
                          <Badge>{PRIORITY_LABEL[r.priority] ?? r.priority}</Badge>
                          {r.isHardCondition && <Badge tone="amber">Hard condition</Badge>}
                          {r.critical && <Badge tone="red">Critical</Badge>}
                          {r.excluded && <Badge>Excluded</Badge>}
                          {r.spanStart === null && <Badge tone="amber">Not located in text</Badge>}
                          {m?.userOverride && <Badge tone="blue">Your match</Badge>}
                          {r.origin === "user" ? <Badge tone="blue">Added by you</Badge> : r.userCorrected ? <Badge tone="blue">Corrected</Badge> : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>
          <div ref={detailRef}>
            {sel ? (
              <RequirementDetail key={sel.id + (matchByReq.get(sel.id)?.id ?? "")} jobId={jobId} req={sel} match={matchByReq.get(sel.id) ?? null} facts={data.approvedFacts} onChanged={() => mutate()} />
            ) : (
              reqs.length > 0 && <p className="text-sm text-slate-500">Select a requirement or a highlight to see details, evidence and corrections.</p>
            )}
          </div>
        </div>
      </div>

      {currentAnalysis && <EligibilityPanel jobId={jobId} items={currentAnalysis.eligibility} facts={currentAnalysis.facts} reqById={reqById} onChanged={() => mutate()} />}
      <VersionsPanel data={data} onAdd={() => setVersionOpen(true)} />
      <HistoryPanel data={data} />

      {addOpen && (
        <AddRequirementDialog
          jobId={jobId}
          initial={addOpen}
          onClose={() => setAddOpen(null)}
          onSaved={async (id) => {
            setAddOpen(null);
            setSelection(null);
            window.getSelection()?.removeAllRanges();
            await mutate();
            setSelected(id);
          }}
        />
      )}
      {versionOpen && (
        <AddVersionDialog
          jobId={jobId}
          onClose={() => setVersionOpen(false)}
          onSaved={async () => {
            setVersionOpen(false);
            setSelected(null);
            await mutate();
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

const GAP_LABEL: Record<string, string> = { missing_skill: "Missing skill — no related evidence", missing_documentation: "Missing documentation — related experience exists but is not documented as approved evidence" };

function RequirementDetail({ jobId, req, match, facts, onChanged }: { jobId: string; req: RequirementRow; match: MatchRowView | null; facts: FactRef[]; onChanged: () => void }) {
  const [c, setC] = useState({ category: req.category, mandatoryState: req.mandatoryState, priority: req.priority, critical: req.critical, isHardCondition: req.isHardCondition, excluded: req.excluded });
  const [ov, setOv] = useState({ state: match?.userOverride ? match.state : "", evidenceIds: match?.userOverride ? match.evidenceIds : ([] as string[]), rationale: "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const dirty = c.category !== req.category || c.mandatoryState !== req.mandatoryState || c.priority !== req.priority || c.critical !== req.critical || c.isHardCondition !== req.isHardCondition || c.excluded !== req.excluded;
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
      toast(ok);
      onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Section title={req.term} description={req.origin === "user" ? "Added by you" : req.userCorrected ? "Extracted by AI, corrected by you" : "Extracted by AI"}>
      <div className="space-y-3 text-sm">
        <div>
          <h3 className="text-xs font-semibold uppercase text-slate-500">Quote from the JD</h3>
          {req.quote ? <blockquote className="border-l-2 border-slate-300 pl-2 italic text-slate-800">“{req.quote}”</blockquote> : <p className="text-slate-500">No quote.</p>}
          {req.spanStart === null && <p className="text-xs text-amber-800">Not located in the original text (the quote could not be verified, so it is not highlighted).</p>}
        </div>
        {req.rationale && (
          <div>
            <h3 className="text-xs font-semibold uppercase text-slate-500">Classification rationale</h3>
            <p className="text-slate-700">{req.rationale}</p>
          </div>
        )}
        <div>
          <h3 className="text-xs font-semibold uppercase text-slate-500">Match</h3>
          <div className="flex flex-wrap items-center gap-2">
            <MatchBadge state={match?.state} />
            {match?.userOverride && <Badge tone="blue">Your override</Badge>}
          </div>
          {match?.rationale && <p className="mt-1 text-slate-700">{match.rationale}</p>}
          {match?.gapType && <p className="mt-1 text-slate-700">Gap: {GAP_LABEL[match.gapType] ?? match.gapType}</p>}
          <div className="mt-2">
            <FactList facts={match?.evidence ?? []} />
          </div>
          <Link className="mt-2 inline-block text-indigo-700 underline" href={`/profile/mining?requirementId=${encodeURIComponent(req.id)}`}>
            Find or document evidence
          </Link>
        </div>

        <div className="rounded border border-slate-200 p-2">
          <h3 className="mb-2 text-sm font-semibold text-slate-800">Correct classification</h3>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Category">{(id) => <Select id={id} value={c.category} onChange={(e) => setC((s) => ({ ...s, category: e.target.value }))} options={options(CATEGORY_LABEL)} />}</Field>
            <Field label="Mandatory state">{(id) => <Select id={id} value={c.mandatoryState} onChange={(e) => setC((s) => ({ ...s, mandatoryState: e.target.value }))} options={options(MANDATORY_LABEL)} />}</Field>
            <Field label="Priority">{(id) => <Select id={id} value={c.priority} onChange={(e) => setC((s) => ({ ...s, priority: e.target.value }))} options={options(PRIORITY_LABEL)} />}</Field>
          </div>
          <div className="mt-2 flex flex-wrap gap-3">
            <Checkbox label="Critical" checked={c.critical} onChange={(v) => setC((s) => ({ ...s, critical: v }))} />
            <Checkbox label="Hard eligibility condition" checked={c.isHardCondition} onChange={(v) => setC((s) => ({ ...s, isHardCondition: v }))} />
            <Checkbox label="Exclude from scoring" checked={c.excluded} onChange={(v) => setC((s) => ({ ...s, excluded: v }))} />
          </div>
          <Button className="mt-2" disabled={!dirty || !!busy} loading={busy === "correct"} onClick={() => run("correct", () => api(`/api/jobs/${jobId}/requirements/${req.id}`, { method: "PATCH", body: c }), "Correction saved — recalculate scores or rerun matching")}>
            Save correction
          </Button>
        </div>

        <div className="rounded border border-slate-200 p-2">
          <h3 className="mb-2 text-sm font-semibold text-slate-800">Set match state manually</h3>
          <Field label="Match state">
            {(id) => <Select id={id} value={ov.state} onChange={(e) => setOv((s) => ({ ...s, state: e.target.value }))} options={[{ value: "", label: "Choose…" }, ...options(MATCH_LABEL)]} />}
          </Field>
          {(ov.state === "supported" || ov.state === "partial" || ov.state === "contradicted") && (
            <fieldset className="mt-2">
              <legend className="text-sm font-medium text-slate-700">Approved evidence</legend>
              {facts.length ? (
                <div className="mt-1 max-h-40 space-y-1 overflow-y-auto">
                  {facts.map((f) => (
                    <Checkbox
                      key={f.id}
                      label={
                        <span>
                          <span className="text-xs uppercase text-slate-500">{f.type}</span> {f.text}
                        </span>
                      }
                      checked={ov.evidenceIds.includes(f.id)}
                      onChange={(v) => setOv((s) => ({ ...s, evidenceIds: v ? [...s.evidenceIds, f.id] : s.evidenceIds.filter((x) => x !== f.id) }))}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500">
                  No approved evidence yet. <Link className="underline" href={`/profile/mining?requirementId=${encodeURIComponent(req.id)}`}>Document evidence</Link> first.
                </p>
              )}
            </fieldset>
          )}
          <Field label="Reason (optional)" className="mt-2">{(id) => <Input id={id} value={ov.rationale} onChange={(e) => setOv((s) => ({ ...s, rationale: e.target.value }))} />}</Field>
          {(ov.state === "supported" || ov.state === "partial") && !ov.evidenceIds.length && <p className="mt-1 text-xs text-amber-800">Link at least one approved evidence item for a supported or partial match.</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              disabled={!ov.state || !!busy || ((ov.state === "supported" || ov.state === "partial") && !ov.evidenceIds.length)}
              loading={busy === "override"}
              onClick={() => run("override", () => api(`/api/jobs/${jobId}/matches`, { method: "PUT", body: { requirementId: req.id, state: ov.state, evidenceIds: ov.evidenceIds, rationale: ov.rationale || null } }), "Match state saved and scores recalculated")}
            >
              Save match state
            </Button>
            {match?.userOverride && (
              <Button variant="ghost" loading={busy === "clear"} disabled={!!busy} onClick={() => run("clear", () => api(`/api/jobs/${jobId}/matches`, { method: "PUT", body: { requirementId: req.id, state: null } }), "Override cleared")}>
                Clear override
              </Button>
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">Your match state is kept when matching is rerun.</p>
        </div>
        {err && (
          <p className="text-sm text-red-700" role="alert">
            {err}
          </p>
        )}
      </div>
    </Section>
  );
}

function EligibilityPanel({ jobId, items, facts, reqById, onChanged }: { jobId: string; items: EligibilityView[]; facts: FactRef[]; reqById: Map<string, RequirementRow>; onChanged: () => void }) {
  const factById = new Map(facts.map((f) => [f.id, f]));
  return (
    <Section title="Eligibility" description="Explicit hard conditions (experience, location, work authorisation, language, licences). Unknown sponsorship is neither a rejection nor a confirmation. Your overrides are logged.">
      {!items.length ? (
        <p className="text-sm text-slate-500">No explicit hard conditions identified. Mark a requirement as a hard eligibility condition to list it here.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((e, i) => (
            <EligibilityItemRow key={`${e.requirementId ?? e.condition}-${i}-${e.state}`} jobId={jobId} item={e} req={e.requirementId ? (reqById.get(e.requirementId) ?? null) : null} evidence={e.evidenceIds.map((id) => factById.get(id)).filter((f): f is FactRef => !!f)} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function EligibilityItemRow({ jobId, item, req, evidence, onChanged }: { jobId: string; item: EligibilityView; req: RequirementRow | null; evidence: FactRef[]; onChanged: () => void }) {
  const [state, setState] = useState(item.userOverride ? item.state : "");
  const [note, setNote] = useState(item.overrideNote ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (s: string | null) => {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/jobs/${jobId}/eligibility`, { method: "PUT", body: { requirementId: item.requirementId, condition: item.condition, state: s, note: note || null } });
      toast(s ? "Eligibility override saved" : "Override cleared");
      onChanged();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="rounded border border-slate-200 p-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <EligBadge state={item.state} />
        <Badge>{item.type.replace(/_/g, " ")}</Badge>
        {item.nonNegotiable && <Badge tone="violet">Required</Badge>}
        {item.userOverride && <Badge tone="blue">Your override{item.originalState ? ` (assessed: ${ELIG_LABEL[item.originalState] ?? item.originalState})` : ""}</Badge>}
        {req && <span className="text-xs text-slate-500">Requirement: {req.term}</span>}
      </div>
      <p className="mt-1 text-slate-800">{item.condition}</p>
      <p className="text-slate-600">{item.explanation}</p>
      {evidence.length > 0 && (
        <div className="mt-1">
          <FactList facts={evidence} />
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <Field label="Override" className="w-44">
          {(id) => <Select id={id} value={state} onChange={(e) => setState(e.target.value)} options={[{ value: "", label: "Choose…" }, ...options(ELIG_LABEL)]} />}
        </Field>
        <Field label="Note (logged)" className="w-64">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. I hold a Blue Card" />}</Field>
        <Button disabled={!state || busy} loading={busy} onClick={() => save(state)}>
          Save override
        </Button>
        {item.userOverride && (
          <Button variant="ghost" disabled={busy} onClick={() => save(null)}>
            Clear
          </Button>
        )}
      </div>
      {err && (
        <p className="mt-1 text-sm text-red-700" role="alert">
          {err}
        </p>
      )}
    </li>
  );
}

function VersionsPanel({ data, onAdd }: { data: Workspace; onAdd: () => void }) {
  return (
    <Section title="JD versions" description="Each version is an immutable snapshot. Adding a version marks the analysis and dependent drafts stale; nothing is deleted." actions={<Button onClick={onAdd}>Add new version</Button>}>
      <Table
        columns={[
          { key: "v", label: "Version" },
          { key: "date", label: "Saved" },
          { key: "source", label: "Source" },
          { key: "hash", label: "Content hash" },
        ]}
        rows={data.jdVersions.map((v) => ({
          __key: v.id,
          v: (
            <span>
              v{v.version} {v.id === data.jdVersion?.id && <Badge tone="blue">Current</Badge>}
            </span>
          ),
          date: formatDate(v.retrievedAt ?? v.createdAt, true),
          source: v.sourceUrl ? (
            <a className="break-all text-indigo-700 underline" href={v.sourceUrl} target="_blank" rel="noreferrer noopener">
              {v.sourceUrl}
            </a>
          ) : (
            "Pasted text"
          ),
          hash: <code className="text-xs">{v.contentHash.slice(0, 12)}</code>,
        }))}
      />
    </Section>
  );
}

function HistoryPanel({ data }: { data: Workspace }) {
  return (
    <Section title="Analysis history" description="Every analysis is kept as an immutable version.">
      <Table
        columns={[
          { key: "v", label: "Version" },
          { key: "date", label: "Date" },
          { key: "jd", label: "JD" },
          { key: "fit", label: "Job fit" },
          { key: "cov", label: "Coverage" },
          { key: "kw", label: "Keywords" },
          { key: "model", label: "Model / method" },
          { key: "stale", label: "State" },
        ]}
        rows={data.analysisHistory.map((h) => ({
          __key: h.id,
          v: `v${h.version}`,
          date: formatDate(h.createdAt, true),
          jd: h.jdVersion ? `v${h.jdVersion}` : "—",
          fit: h.fitScore === null ? "Not enough evidence" : pct(h.fitScore),
          cov: pct(h.assessmentCoverage),
          kw: h.keywordCoverage === null ? "—" : pct(h.keywordCoverage),
          model: (
            <span className="text-xs">
              {h.model ?? "No AI"} · {KIND_LABEL[h.kind ?? ""] ?? h.kind ?? ""}
            </span>
          ),
          stale: h.stale ? <Badge tone="amber">Stale</Badge> : <Badge tone="green">Current inputs</Badge>,
        }))}
        empty={<p className="p-2 text-sm text-slate-500">No analyses yet.</p>}
      />
    </Section>
  );
}

function AddRequirementDialog({ jobId, initial, onClose, onSaved }: { jobId: string; initial: { start: number | null; end: number | null; text: string }; onClose: () => void; onSaved: (id: string) => void }) {
  const fromSelection = initial.start !== null && initial.end !== null;
  const [f, setF] = useState({ term: initial.text.trim().slice(0, 120), quote: initial.text, category: "skill", mandatoryState: "unclear", priority: "medium", critical: false, isHardCondition: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add requirement"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!f.term.trim()}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                const r = await api<{ requirement: { id: string } }>(`/api/jobs/${jobId}/requirements`, {
                  body: { term: f.term.trim(), quote: fromSelection ? null : f.quote.trim() || null, spanStart: fromSelection ? initial.start : null, spanEnd: fromSelection ? initial.end : null, category: f.category, mandatoryState: f.mandatoryState, priority: f.priority, critical: f.critical, isHardCondition: f.isHardCondition },
                });
                toast("Requirement added — recalculate scores to include it");
                onSaved(r.requirement.id);
              } catch (e) {
                setErr(errorMessage(e));
                setBusy(false);
              }
            }}
          >
            Add requirement
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        {fromSelection ? (
          <div>
            <p className="text-sm font-medium text-slate-700">Selected JD text</p>
            <blockquote className="mt-1 border-l-2 border-slate-300 pl-2 text-sm italic">“{initial.text}”</blockquote>
          </div>
        ) : (
          <Field label="Quote from the JD (optional)" hint="If the text is found in the JD it will be highlighted.">
            {(id) => <Textarea id={id} value={f.quote} onChange={(e) => setF((s) => ({ ...s, quote: e.target.value }))} />}
          </Field>
        )}
        <Field label="Requirement term" required hint="Short normalised name, e.g. SQL, 5+ years product management, German C1.">
          {(id) => <Input id={id} value={f.term} onChange={(e) => setF((s) => ({ ...s, term: e.target.value }))} />}
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Category">{(id) => <Select id={id} value={f.category} onChange={(e) => setF((s) => ({ ...s, category: e.target.value }))} options={options(CATEGORY_LABEL)} />}</Field>
          <Field label="Mandatory state">{(id) => <Select id={id} value={f.mandatoryState} onChange={(e) => setF((s) => ({ ...s, mandatoryState: e.target.value }))} options={options(MANDATORY_LABEL)} />}</Field>
          <Field label="Priority">{(id) => <Select id={id} value={f.priority} onChange={(e) => setF((s) => ({ ...s, priority: e.target.value }))} options={options(PRIORITY_LABEL)} />}</Field>
        </div>
        <div className="flex flex-wrap gap-3">
          <Checkbox label="Critical" checked={f.critical} onChange={(v) => setF((s) => ({ ...s, critical: v }))} />
          <Checkbox label="Hard eligibility condition" checked={f.isHardCondition} onChange={(v) => setF((s) => ({ ...s, isHardCondition: v }))} />
        </div>
        {err && (
          <p className="text-sm text-red-700" role="alert">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}

function AddVersionDialog({ jobId, onClose, onSaved }: { jobId: string; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add a new JD version"
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!text.trim() && !url.trim()}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await api(`/api/jobs/${jobId}/jd`, { body: { text: text.trim() || null, url: url.trim() || null } });
                toast("New JD version saved — analysis marked stale");
                onSaved();
              } catch (e) {
                setErr(errorMessage(e));
                setBusy(false);
              }
            }}
          >
            Save version
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Public URL (optional)" hint="Used only if no text is pasted. Sign-in pages are never bypassed.">
          {(id) => <Input id={id} type="url" value={url} onChange={(e) => setUrl(e.target.value)} />}
        </Field>
        <Field label="Updated job description text">{(id) => <Textarea id={id} className="min-h-[240px] font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />}</Field>
        <p className="text-xs text-slate-500">Your corrected and manually added requirements are carried over when the new version is extracted.</p>
        {err && (
          <p className="text-sm text-red-700" role="alert">
            {err}
          </p>
        )}
      </div>
    </Dialog>
  );
}
