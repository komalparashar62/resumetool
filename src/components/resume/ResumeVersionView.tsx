"use client";
import { useEffect, useState } from "react";
import type { ResumeContent, KeywordCoverage, LocaleRuleSet } from "@/lib/db/schema";
import type { ClaimReviewResult, ResumeDiff, ResumeValidation, RecruiterPerspective } from "@/lib/resume/types";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, Dialog, ErrorState, Field, FixtureLabel, Input, LoadingState, Notice, Section, Select, StaleBadge, TabPanel, Tabs, formatDate, toast } from "@/components/ui";
import { ResumeEditor } from "./ResumeEditor";
import { ResumePreview } from "./ResumePreview";
import { DiffView } from "./DiffView";
import { ValidationReport } from "./ValidationReport";
import { ExportPanel } from "./ExportPanel";
import { ClaimReviewPanel, KeywordPanel, RecruiterReviewPanel } from "./ReviewPanels";
import { ResumeStatusBadge, SOURCE_LABEL, WarningsList, useObjectUrl, type AiStatus, type LocaleOption, type VersionSummary } from "./shared";

interface Detail {
  version: {
    id: string;
    jobId: string | null;
    version: number;
    name: string;
    status: string;
    localeCode: string;
    localeRuleVersion: number | null;
    content: ResumeContent;
    diff: ResumeDiff | null;
    warnings: { code: string; message: string; entryId?: string }[];
    claimReview: ClaimReviewResult | null;
    validation: ResumeValidation | null;
    source: string;
    model: string | null;
    promptVersion: string | null;
    manualException: string | null;
    stale: boolean;
    parentVersionId: string | null;
    createdAt: string;
    approvedAt: string | null;
  };
  summary: VersionSummary;
  job: { id: string; title: string; companyName: string | null; locationConfirmed: boolean; countryCode: string | null } | null;
  exports: { id: string; format: string; filename: string; size: number; validated: boolean; localeRuleVersion: number | null; createdAt: string }[];
  reviews: { id: string; perspectives: RecruiterPerspective[]; appliedSuggestionIds: string[]; model: string | null; createdAt: string }[];
  facts: Record<string, { kind: string; label: string; text: string; metric: string | null; contribution: string | null; approved: boolean }>;
  requirements: Record<string, { id: string; term: string; mandatoryState: string; category: string; quote: string | null; critical: boolean }>;
  keywordCoverage: KeywordCoverage | null;
  rule: { id: string; code: string; name: string; version: number; verification: string; reviewedAt: string | null; rules: LocaleRuleSet; sources: { title: string; url: string; reviewedAt: string | null }[] };
  newerRuleVersion: number | null;
  siblings: VersionSummary[];
  ai: AiStatus;
  locales: LocaleOption[];
}

function findEntry(draft: ResumeContent | null, selected: string | null) {
  if (!draft || !selected) return null;
  for (const s of draft.sections) for (const i of s.items) for (const e of i.entries) if (e.id === selected) return { entry: e, section: s, item: i };
  return null;
}

/** One resume version: editor + preview, checks, reviews, diff, exports and lifecycle actions. */
export function ResumeVersionView({ versionId, onVersionCreated, onDeleted }: { versionId: string; onVersionCreated: (id: string) => void; onDeleted?: () => void }) {
  const { data, error, isLoading, mutate } = useApi<Detail>(`/api/resumes/${versionId}`);
  const [draft, setDraft] = useState<ResumeContent | null>(null);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState("edit");
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [locale, setLocale] = useState("");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [readyOpen, setReadyOpen] = useState(false);
  const [exception, setException] = useState("");
  const [compareWith, setCompareWith] = useState("");
  const [compareDiff, setCompareDiff] = useState<ResumeDiff | null>(null);
  const [deleteImpact, setDeleteImpact] = useState<{ exports: number; reviews: number; applications: number; submitted: boolean } | null>(null);
  const toUrl = useObjectUrl();

  useEffect(() => {
    if (data?.version) {
      setDraft(structuredClone(data.version.content));
      setDirty(false);
      setLocale(data.version.localeCode);
    }
  }, [data?.version?.id]);
  useEffect(() => {
    setSelected(null);
    setCompareDiff(null);
    setCompareWith("");
    setPdfUrl(null);
  }, [versionId]);

  const v = data?.version;
  const readOnly = v?.status === "submitted";
  const selectedEntry = findEntry(draft, selected);

  if (isLoading) return <LoadingState label="Loading resume version…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data || !v || !draft) return null;

  const act = async <T,>(key: string, fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(key);
    try {
      const r = await fn();
      if (ok) toast(ok);
      return r;
    } catch (e) {
      toast(errorMessage(e), "red");
      return undefined;
    } finally {
      setBusy(null);
    }
  };
  const created = (r: { version: { id: string } } | undefined) => {
    if (r?.version?.id) onVersionCreated(r.version.id);
  };
  const save = () => act("save", () => api<{ version: { id: string } }>(`/api/resumes/${v.id}`, { method: "PUT", body: { content: draft } }), "Saved as a new revision").then(created);
  const regenerate = (sectionId: string, replaceManual: boolean) =>
    act("regen:" + sectionId, () => api<{ version: { id: string } }>(`/api/resumes/${v.id}/regenerate`, { body: { sectionId, replaceManual, mode: data.ai.configured ? "ai" : "assemble" } }), "Section regenerated as a new draft").then(created);
  const changeLocale = () => act("locale", () => api<{ version: { id: string } }>(`/api/resumes/${v.id}/locale`, { body: { localeCode: locale } }), "Locale changed — new draft created").then(created);
  const validate = () =>
    act("validate", () => api(`/api/resumes/${v.id}/validate`, { method: "POST" }), "ATS checks complete").then(() => {
      mutate();
      setTab("checks");
    });
  const renderPdf = () =>
    act("render", async () => {
      const res = await fetch(`/api/resumes/${v.id}/render?format=pdf`, { credentials: "same-origin" });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? `Render failed (${res.status})`);
      setPdfUrl(toUrl(await res.blob()));
    });
  const markReady = (label?: string) =>
    act("ready", () => api(`/api/resumes/${v.id}/ready`, { body: { manualException: label ?? null } }), "Marked ready").then((r) => {
      if (r) {
        setReadyOpen(false);
        setException("");
        mutate();
      }
    });
  const restore = (id: string) => act("restore", () => api<{ version: { id: string } }>(`/api/resumes/${id}/restore`, { method: "POST" }), "Restored as a new draft").then(created);
  const compare = (other: string) => {
    setCompareWith(other);
    setCompareDiff(null);
    if (other) act("compare", () => api<{ diff: ResumeDiff }>(`/api/resumes/${other}/compare?with=${v.id}`)).then((r) => r && setCompareDiff(r.diff));
  };
  const askDelete = () => act("impact", () => api<{ impact: { exports: number; reviews: number; applications: number; submitted: boolean } }>(`/api/resumes/${v.id}?impact=1`)).then((r) => r && setDeleteImpact(r.impact));
  const doDelete = () =>
    act("delete", () => api(`/api/resumes/${v.id}`, { method: "DELETE", body: { confirm: true } }), "Version deleted").then((r) => {
      if (r) {
        setDeleteImpact(null);
        onDeleted?.();
      }
    });

  const blocking = v.warnings.filter((w) => ["unsupported_claim", "unsupported_metric", "stage_claim"].includes(w.code));
  const selectEntry = (id: string) => {
    setSelected(id);
    if (tab !== "edit") setTab("edit");
  };

  return (
    <div className="space-y-3">
      <Section>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold text-slate-900">
            v{v.version} · {v.name}
          </h3>
          <ResumeStatusBadge status={v.status} />
          <Badge>{SOURCE_LABEL[v.source] ?? v.source}</Badge>
          <Badge tone="neutral">
            Locale {v.localeCode} · rule v{v.localeRuleVersion ?? "?"} ({data.rule.verification})
          </Badge>
          <StaleBadge stale={v.stale} />
          <FixtureLabel isFixture={v.model === "test-fixture"} />
          {blocking.length > 0 && <Badge tone="red">{blocking.length} blocking issue(s)</Badge>}
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Created {formatDate(v.createdAt, true)} · {v.model ? `model ${v.model}, ${v.promptVersion}` : v.promptVersion ? `deterministic (${v.promptVersion})` : "manual"} · template ATS single column
          {v.manualException && ` · Ready by manual exception: “${v.manualException}”`}
        </p>
        {readOnly && (
          <Notice tone="blue" title="Submitted snapshot">
            This version was submitted and cannot be changed. Restore it as a new draft to edit.
          </Notice>
        )}
        {data.newerRuleVersion && <Notice tone="amber">The {v.localeCode} locale profile has a newer version (v{data.newerRuleVersion}). Use “Change locale” with the same code to apply it as a new draft.</Notice>}
        {data.job && !data.job.locationConfirmed && <Notice tone="amber">Confirm the job location before country-specific export (Job → Overview). This resume uses the {v.localeCode} profile.</Notice>}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Locale / template" className="min-w-[220px]">
            {(id) => <Select id={id} value={locale} onChange={(e) => setLocale(e.target.value)} options={data.locales.map((l) => ({ value: l.code, label: `${l.code} — ${l.name} (v${l.version})` }))} />}
          </Field>
          <Button onClick={changeLocale} loading={busy === "locale"} disabled={!!busy || (locale === v.localeCode && !data.newerRuleVersion)}>
            Change locale (new draft)
          </Button>
          <Button onClick={renderPdf} loading={busy === "render"} disabled={!!busy}>
            Render PDF
          </Button>
          <Button onClick={validate} loading={busy === "validate"} disabled={!!busy}>
            Run ATS checks
          </Button>
          {v.status !== "ready" && !readOnly && (
            <Button variant="primary" onClick={() => (v.status === "validated" ? markReady() : setReadyOpen(true))} loading={busy === "ready"} disabled={!!busy}>
              Mark ready
            </Button>
          )}
          <Button onClick={() => restore(v.id)} loading={busy === "restore"} disabled={!!busy}>
            Restore as new draft
          </Button>
          <Button variant="ghost" onClick={askDelete} disabled={!!busy}>
            Delete version
          </Button>
        </div>
      </Section>

      <Tabs
        label="Resume version"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "edit", label: "Editor & preview" },
          { id: "changes", label: "Changes" },
          { id: "checks", label: "Checks", count: v.warnings.length },
          { id: "keywords", label: "Keywords" },
          { id: "claims", label: "Claim review" },
          { id: "recruiter", label: "Recruiter review" },
          { id: "exports", label: "Downloads", count: data.exports.length },
        ]}
      />

      <TabPanel id="edit" active={tab}>
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" onClick={save} disabled={!dirty || readOnly || !!busy} loading={busy === "save"}>
                Save as new revision
              </Button>
              {dirty && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setDraft(structuredClone(v.content));
                    setDirty(false);
                  }}
                >
                  Discard changes
                </Button>
              )}
              {dirty && <span className="text-sm text-amber-800">Unsaved changes</span>}
              {!data.ai.configured && <span className="text-xs text-slate-600">No AI provider: section regeneration uses the deterministic assembler.</span>}
            </div>
            <ResumeEditor
              content={draft}
              readOnly={readOnly}
              onChange={(c) => {
                setDraft(c);
                setDirty(true);
              }}
              selectedEntryId={selected}
              onSelectEntry={setSelected}
              onRegenerate={regenerate}
              regenerating={busy?.startsWith("regen:") ? busy.slice(6) : null}
              warnings={v.warnings}
            />
          </div>
          <div className="space-y-3 xl:sticky xl:top-2 xl:self-start">
            {selectedEntry && (
              <Section title="Selected entry: evidence and requirements">
                <p className="mb-2 text-sm text-slate-800">{selectedEntry.entry.text || <em>Empty entry</em>}</p>
                <h4 className="text-xs font-medium uppercase text-slate-500">Cited approved facts</h4>
                {selectedEntry.entry.evidenceIds.length ? (
                  <ul className="mb-2 space-y-1 text-sm">
                    {selectedEntry.entry.evidenceIds.map((id) => {
                      const f = data.facts[id];
                      return (
                        <li key={id} className="rounded bg-slate-50 p-1.5">
                          <Badge tone={f?.approved ? "green" : "red"}>{f ? f.kind : "unknown"}</Badge> {f?.text ?? "Not part of this saved version yet — save to resolve."}
                          {f?.metric && <span className="block text-xs text-slate-600">Metric: {f.metric}</span>}
                          {f?.contribution && <span className="block text-xs text-slate-600">Contribution: {f.contribution}</span>}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mb-2 text-sm text-red-800">No approved evidence cited.</p>
                )}
                <h4 className="text-xs font-medium uppercase text-slate-500">Mapped requirements</h4>
                {selectedEntry.entry.requirementIds.length ? (
                  <ul className="mb-2 space-y-1 text-sm">
                    {selectedEntry.entry.requirementIds.map((id) => {
                      const r = data.requirements[id];
                      return <li key={id}>{r ? `${r.term} (${r.mandatoryState})${r.quote ? ` — “${r.quote}”` : ""}` : "Requirement from an older analysis"}</li>;
                    })}
                  </ul>
                ) : (
                  <p className="mb-2 text-sm text-slate-600">None mapped.</p>
                )}
                <WarningsList warnings={v.warnings.filter((w) => w.entryId === selectedEntry.entry.id)} />
              </Section>
            )}
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-medium text-slate-800">Preview ({data.rule.rules.pageSize === "LETTER" ? "US Letter" : "A4"}){dirty ? " — unsaved edits" : ""}</h3>
            </div>
            <ResumePreview content={draft} pageSize={data.rule.rules.pageSize} selectedEntryId={selected} onSelectEntry={setSelected} />
          </div>
        </div>
      </TabPanel>

      <TabPanel id="changes" active={tab}>
        <Section title="Changes from the previous version">
          <DiffView diff={v.diff} />
        </Section>
        <Section title="Compare with another version" className="mt-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Other version (before)" className="min-w-[260px]">
              {(id) => (
                <Select
                  id={id}
                  value={compareWith}
                  onChange={(e) => compare(e.target.value)}
                  options={[{ value: "", label: "Choose a version…" }, ...data.siblings.filter((s) => s.id !== v.id).map((s) => ({ value: s.id, label: `v${s.version} · ${s.status} · ${s.localeCode} · ${formatDate(s.createdAt)}` }))]}
                />
              )}
            </Field>
            {compareWith && (
              <Button onClick={() => restore(compareWith)} loading={busy === "restore"}>
                Restore that version as new draft
              </Button>
            )}
          </div>
          {busy === "compare" && <LoadingState label="Comparing…" />}
          {compareDiff && (
            <div className="mt-3">
              <DiffView diff={compareDiff} />
            </div>
          )}
        </Section>
      </TabPanel>

      <TabPanel id="checks" active={tab}>
        <Section title="Warnings and blocking issues">
          <WarningsList warnings={v.warnings} onSelectEntry={selectEntry} />
        </Section>
        <Section title="ATS validation report" className="mt-3" actions={<Button onClick={validate} loading={busy === "validate"}>Run ATS checks</Button>}>
          <ValidationReport validation={v.validation} onSelectEntry={selectEntry} />
        </Section>
      </TabPanel>

      <TabPanel id="keywords" active={tab}>
        <Section title="Keyword coverage">
          <KeywordPanel coverage={data.keywordCoverage} />
        </Section>
      </TabPanel>

      <TabPanel id="claims" active={tab}>
        <Section title="Claim review">
          <ClaimReviewPanel versionId={v.id} review={v.claimReview} onDone={() => mutate()} onSelectEntry={selectEntry} />
        </Section>
      </TabPanel>

      <TabPanel id="recruiter" active={tab}>
        <Section title="Recruiter and hiring-manager simulation">
          <RecruiterReviewPanel versionId={v.id} reviews={data.reviews} aiConfigured={data.ai.configured} readOnly={false} onApplied={onVersionCreated} onDone={() => mutate()} />
        </Section>
      </TabPanel>

      <TabPanel id="exports" active={tab}>
        <Section title="Downloads">
          <ExportPanel versionId={v.id} exports={data.exports} onDone={() => mutate()} onSelectEntry={selectEntry} />
        </Section>
      </TabPanel>

      <Dialog open={!!pdfUrl} onClose={() => setPdfUrl(null)} title="Rendered PDF (draft preview)" wide footer={pdfUrl ? <a className="text-sm text-indigo-700 underline" href={pdfUrl} download={`resume-v${v.version}-draft.pdf`}>Download this draft PDF</a> : undefined}>
        {pdfUrl && <iframe title="Rendered resume PDF" src={pdfUrl} className="h-[70vh] w-full rounded border border-slate-200" />}
      </Dialog>

      <Dialog
        open={readyOpen}
        onClose={() => setReadyOpen(false)}
        title="Mark ready with a manual exception"
        footer={
          <>
            <Button onClick={() => setReadyOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={exception.trim().length < 5} loading={busy === "ready"} onClick={() => markReady(exception.trim())}>
              Mark ready
            </Button>
          </>
        }
      >
        <p className="mb-2 text-sm text-slate-700">This version has not passed validation (critical ATS checks and claim checks). To mark it ready anyway, type a short label explaining why. It is stored with the version.</p>
        <Field label="Manual-exception label" required>
          {(id) => <Input id={id} value={exception} onChange={(e) => setException(e.target.value)} placeholder="e.g. Employer requested this exact format" />}
        </Field>
      </Dialog>

      <ConfirmDialog
        open={!!deleteImpact}
        onClose={() => setDeleteImpact(null)}
        onConfirm={doDelete}
        danger
        loading={busy === "delete"}
        title="Delete this resume version?"
        confirmLabel="Delete permanently"
        impact={
          deleteImpact && (
            <ul className="list-disc pl-5">
              <li>{deleteImpact.exports} exported file(s) will be deleted.</li>
              <li>{deleteImpact.reviews} recruiter review(s) will be deleted.</li>
              {deleteImpact.applications > 0 && <li>{deleteImpact.applications} application(s) reference this version as the submitted resume; that link will no longer resolve.</li>}
              {deleteImpact.submitted && <li>This is a submitted snapshot.</li>}
              <li>This cannot be undone.</li>
            </ul>
          )
        }
      />
    </div>
  );
}
