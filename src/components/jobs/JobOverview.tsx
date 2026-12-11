"use client";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RunPanel } from "@/components/run/RunPanel";
import { Badge, Button, ButtonLink, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, FixtureLabel, InfoTip, Input, KeyValue, LoadingState, Notice, Section, Select, StaleBadge, TaskStatusBadge, cx, formatDate, toast } from "@/components/ui";
import { ApiError, api, errorMessage } from "@/lib/client/api";
import { LOCALE_SEEDS } from "@/lib/seed/locales";
import { DuplicateDialog } from "./DuplicateDialog";
import { EligBadge, MATCH_LABEL, PrefBadge, pct } from "./shared";
import { useJobWorkspace, type Workspace } from "./workspace";


export function JobOverview({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { data, error, isLoading, mutate } = useJobWorkspace(jobId);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [dupOpen, setDupOpen] = useState(false);

  if (error) return <ErrorState error={error} onRetry={() => mutate()} title="Could not load this job" />;
  if (isLoading || !data) return <LoadingState label="Loading job…" />;
  const { job, analysis, ai } = data;

  const act = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    setActionError(null);
    try {
      await fn();
      if (ok) toast(ok);
      await mutate();
      router.refresh();
    } catch (e) {
      setActionError(e);
    } finally {
      setBusy(null);
    }
  };
  const analyse = () => act("analyse", () => api(`/api/jobs/${jobId}/analyse`, { method: "POST", body: {} }), "Analysis complete");
  const rescore = () => act("rescore", () => api(`/api/jobs/${jobId}/analysis`, { body: { action: "rescore" } }), "Scores recalculated");
  const outdatedJd = analysis && data.jdVersion && analysis.jdVersionId !== data.jdVersion.id;
  const thresholds = analysis?.config.scoring?.thresholds ?? { strong: 75, stretch: 50, coverageWarning: 70 };
  const elig = analysis?.eligibility ?? [];
  const eligCounts = { meets: elig.filter((e) => e.state === "meets").length, unknown: elig.filter((e) => e.state === "unknown").length, does_not_meet: elig.filter((e) => e.state === "does_not_meet").length };
  const blockers = elig.filter((e) => e.nonNegotiable && e.state === "does_not_meet");

  return (
    <div className="space-y-6">
      {ai.isFixture && <FixtureLabel isFixture />}
      {job.archivedAt && (
        <Notice tone="neutral" title="Archived">
          This job is archived{job.duplicateDecision === "merged" && job.duplicateOfJobId ? (
            <>
              {" "}
              and was merged into{" "}
              <Link className="underline" href={`/jobs/${job.duplicateOfJobId}`}>
                another saved job
              </Link>
            </>
          ) : null}
          . Nothing was deleted.
        </Notice>
      )}
      {data.duplicates.length > 0 && job.duplicateDecision !== "merged" && (
        <Notice tone="amber" title="Possible duplicate">
          {data.duplicates.length === 1 ? data.duplicates[0].reasonText : `${data.duplicates.length} saved jobs look similar.`}{" "}
          <Button variant="ghost" className="underline" onClick={() => setDupOpen(true)}>
            Review duplicates
          </Button>
        </Notice>
      )}
      {actionError != null && <ErrorState error={actionError} title={actionError instanceof ApiError && actionError.code === "provider_not_configured" ? "AI is not configured" : "Action failed"} />}
      {actionError instanceof ApiError && actionError.code === "provider_not_configured" && (
        <Notice tone="blue">
          Manual path: add requirements and set match states on the{" "}
          <Link className="underline" href={`/jobs/${jobId}/analysis`}>
            JD Analysis tab
          </Link>
          , then use “Recalculate scores”. Scores are computed deterministically without AI.
        </Notice>
      )}

      {!analysis ? (
        <EmptyState
          title="Not analysed yet"
          description={
            data.requirements.length
              ? `${data.requirements.length} requirement(s) are saved. Run AI matching, or set match states manually on the JD Analysis tab and recalculate.`
              : "Analyse the job to extract requirements and match them against your approved evidence, or add requirements manually on the JD Analysis tab."
          }
          action={
            <>
              <Button variant="primary" onClick={analyse} loading={busy === "analyse"} disabled={!!busy || !ai.configured} title={ai.configured ? undefined : "AI provider not configured"}>
                Analyse job
              </Button>
              <ButtonLink href={`/jobs/${jobId}/analysis`}>Add requirements manually</ButtonLink>
            </>
          }
        />
      ) : (
        <Verdict
          analysis={analysis}
          thresholds={thresholds}
          elig={elig}
          eligCounts={eligCounts}
          blockers={blockers.length}
          outdatedJd={!!outdatedJd}
          actions={
            <>
              <Button variant="primary" onClick={analyse} loading={busy === "analyse"} disabled={!!busy} title={ai.configured ? undefined : "AI provider not configured"}>
                Rerun matching
              </Button>
              <Button onClick={rescore} loading={busy === "rescore"} disabled={!!busy || !data.requirements.length} title="Recalculate scores from current requirements and match states without AI">
                Recalculate
              </Button>
              <ButtonLink href={`/jobs/${jobId}/analysis`}>Requirements</ButtonLink>
            </>
          }
        />
      )}

      <div className="flex flex-wrap items-center gap-1 text-[13px]">
        <Button variant="ghost" onClick={() => setEditOpen(true)}>
          Edit details
        </Button>
        <Button variant="ghost" onClick={() => act("archive", () => api(`/api/jobs/${jobId}`, { method: "PATCH", body: { archived: !job.archivedAt } }), job.archivedAt ? "Job restored" : "Job archived")} loading={busy === "archive"} disabled={!!busy}>
          {job.archivedAt ? "Unarchive" : "Archive"}
        </Button>
        <Button variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => setConfirmDelete(true)}>
          Delete
        </Button>
        {!ai.configured && <span className="ml-2 text-[12px] text-amber-800">No AI provider: requirements and scores can still be set by hand.</span>}
      </div>

      <RunPanel jobId={jobId} />

      <LocationConfirm data={data} onSaved={() => mutate()} />

      {analysis && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Key strengths">
              {analysis.strengths.length ? (
                <ul className="list-disc space-y-1 pl-5 text-sm text-slate-800">
                  {analysis.strengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No strengths recorded{analysis.config.kind !== "ai" ? " (run AI matching to summarise strengths)" : ""}.</p>
              )}
            </Section>
            <Section title="Gaps">
              {analysis.gaps.length ? (
                <ul className="list-disc space-y-1 pl-5 text-sm text-slate-800">
                  {analysis.gaps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">No gaps recorded.</p>
              )}
              <p className="mt-2 text-xs text-slate-500">
                Missing evidence? Open a requirement on the{" "}
                <Link className="underline" href={`/jobs/${jobId}/analysis`}>
                  JD Analysis tab
                </Link>{" "}
                and use “Find or document evidence”.
              </p>
            </Section>
          </div>

          <Section title="Eligibility" info="Explicit hard conditions only. Unknown (for example sponsorship) is neither a rejection nor a confirmation. Override on the JD Analysis tab.">
            {elig.length ? (
              <ul className="space-y-2">
                {elig.map((e, i) => (
                  <li key={i} className="rounded border border-slate-200 p-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <EligBadge state={e.state} />
                      <Badge>{e.type.replace("_", " ")}</Badge>
                      {e.nonNegotiable && <Badge tone="violet">Required</Badge>}
                      {e.userOverride && <Badge tone="blue">Your override{e.originalState ? ` (was ${e.originalState.replace(/_/g, " ")})` : ""}</Badge>}
                    </div>
                    <p className="mt-1 text-slate-800">{e.condition}</p>
                    <p className="text-slate-600">{e.explanation}</p>
                    {e.overrideNote && <p className="text-slate-600">Note: {e.overrideNote}</p>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No explicit hard conditions identified.</p>
            )}
          </Section>

          <Section title="Career preferences" info="Compared with your saved preferences. Shown separately from job fit; unknowns are never guessed.">
            <ul className="divide-y divide-slate-100 text-sm">
              {analysis.preferenceFit.map((p) => (
                <li key={p.factor} className="grid gap-1 py-2 sm:grid-cols-[10rem_1fr_1fr_auto] sm:items-center">
                  <span className="font-medium text-slate-700">{p.factor}</span>
                  <span>Job: {p.job ?? <span className="text-slate-400">Not stated</span>}</span>
                  <span>You: {p.preference ?? <span className="text-slate-400">Not set</span>}</span>
                  <PrefBadge state={p.state} />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-slate-500">
              Update preferences in{" "}
              <Link className="underline" href="/settings">
                Settings
              </Link>
              .
            </p>
          </Section>

          <RedFlagsPanel analysis={analysis} />

          {analysis.unknowns.length > 0 && (
            <Section title="Unknowns">
              <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                {analysis.unknowns.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            </Section>
          )}
        </>
      )}

      <Section title="Tasks">
        <KeyValue
          items={[
            { label: "Analysis", value: <TaskStatusBadge status={job.analysisStatus} /> },
            { label: "Resume", value: <TaskStatusBadge status={job.resumeStatus} /> },
            { label: "Company research", value: <TaskStatusBadge status={job.researchStatus} /> },
            { label: "Interview prep", value: <TaskStatusBadge status={job.prepStatus} /> },
          ]}
        />
      </Section>

      <JobDetails data={data} />

      {editOpen && <EditJobDialog data={data} onClose={() => setEditOpen(false)} onSaved={async () => { setEditOpen(false); await mutate(); router.refresh(); }} />}
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        danger
        title="Delete this job?"
        confirmLabel="Delete permanently"
        loading={busy === "delete"}
        impact={
          <>
            <p>This permanently deletes the job, its JD versions, requirements, analyses, resume drafts, research, preparation and tracker history for this job.</p>
            <p className="mt-2">To keep the history, archive the job instead.</p>
          </>
        }
        onConfirm={async () => {
          setBusy("delete");
          try {
            await api(`/api/jobs/${jobId}`, { method: "DELETE" });
            toast("Job deleted");
            router.push("/jobs");
          } catch (e) {
            toast(errorMessage(e), "red");
            setBusy(null);
          }
        }}
      />
      {dupOpen && (
        <DuplicateDialog
          open
          jobId={jobId}
          candidates={data.duplicates}
          onClose={() => setDupOpen(false)}
          onDone={async (o) => {
            setDupOpen(false);
            if (o.action === "keep") await mutate();
            else router.push(`/jobs/${o.jobId}`);
          }}
        />
      )}
    </div>
  );
}

function RedFlagsPanel({ analysis }: { analysis: NonNullable<Workspace["analysis"]> }) {
  const explicit = analysis.redFlags.filter((f) => f.kind === "explicit");
  const inferred = analysis.redFlags.filter((f) => f.kind !== "explicit");
  return (
    <Section title="JD red flags" info="Explicit flags quote the job description verbatim. Interpretations are inferences and are labelled as such.">
      {!analysis.redFlags.length ? (
        <p className="text-sm text-slate-500">{analysis.config.kind === "ai" ? "No red flags identified." : "Red flags are identified during AI matching."}</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <div>
            <h3 className="mb-1 text-sm font-semibold text-slate-800">Stated in the JD ({explicit.length})</h3>
            {explicit.length ? (
              <ul className="space-y-2">
                {explicit.map((f, i) => (
                  <li key={i} className="rounded border border-red-200 bg-red-50 p-2 text-sm">
                    <p className="font-medium text-red-900">{f.text}</p>
                    <blockquote className="mt-1 border-l-2 border-red-300 pl-2 italic text-slate-800">“{f.quote}”</blockquote>
                    <p className="mt-1 text-slate-700">{f.explanation}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">None.</p>
            )}
          </div>
          <div>
            <h3 className="mb-1 text-sm font-semibold text-slate-800">Interpretation ({inferred.length})</h3>
            {inferred.length ? (
              <ul className="space-y-2">
                {inferred.map((f, i) => (
                  <li key={i} className="rounded border border-amber-200 bg-amber-50 p-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="amber">Interpretation — not quoted</Badge>
                      <span className="font-medium text-amber-900">{f.text}</span>
                    </div>
                    <p className="mt-1 text-slate-700">{f.explanation}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">None.</p>
            )}
          </div>
        </div>
      )}
    </Section>
  );
}

const LOCALE_OPTIONS = [{ value: "GENERIC", label: "Generic (no country profile)" }, ...LOCALE_SEEDS.filter((l) => l.code !== "GENERIC").map((l) => ({ value: l.code, label: `${l.name} (${l.code})` }))];

function LocationConfirm({ data, onSaved }: { data: Workspace; onSaved: () => void }) {
  const { job } = data;
  const [editing, setEditing] = useState(!job.locationConfirmed);
  const [loc, setLoc] = useState(job.locationText ?? job.locations[0] ?? "");
  const [custom, setCustom] = useState("");
  const [code, setCode] = useState(job.countryCode ?? job.metadata.countryCodeSuggestion ?? "GENERIC");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setEditing(!job.locationConfirmed), [job.locationConfirmed]);
  const choices = [...new Set([...job.locations, ...(job.locationText && !job.locations.includes(job.locationText) ? [job.locationText] : [])])];
  const value = loc === "__custom" ? custom : loc;

  if (!editing)
    return (
      <Section title="Target location" actions={<Button variant="ghost" onClick={() => setEditing(true)}>Change</Button>}>
        <p className="text-sm text-slate-800">
          {job.locationText} · Country profile: <strong>{job.countryCode === "GENERIC" || !job.countryCode ? "Generic" : job.countryCode}</strong> <Badge tone="green">Confirmed</Badge>
        </p>
      </Section>
    );
  return (
    <Section title="Confirm target location" info="Required before a country-specific resume export. Until confirmed, drafts use the generic profile.">
      {job.locations.length > 1 && <p className="mb-2 text-sm text-amber-800">This job lists several locations — pick the one you are applying for.</p>}
      {!job.locations.length && !job.locationText && <p className="mb-2 text-sm text-amber-800">No location is stated in the job description — enter the location you are applying for.</p>}
      {job.metadata.countryCodeSuggestion && <p className="mb-2 text-xs text-slate-600">Suggested country profile: {job.metadata.countryCodeSuggestion} (suggestion only — please confirm).</p>}
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Location" className="w-72">
          {(id) =>
            choices.length ? (
              <Select id={id} value={loc} onChange={(e) => setLoc(e.target.value)} options={[...choices.map((c) => ({ value: c, label: c })), { value: "__custom", label: "Other…" }]} />
            ) : (
              <Input id={id} value={loc} onChange={(e) => setLoc(e.target.value)} placeholder="e.g. Berlin, Germany" />
            )
          }
        </Field>
        {loc === "__custom" && <Field label="Other location" className="w-64">{(id) => <Input id={id} value={custom} onChange={(e) => setCustom(e.target.value)} />}</Field>}
        <Field label="Country profile" className="w-64">
          {(id) => <Select id={id} value={code} onChange={(e) => setCode(e.target.value)} options={LOCALE_OPTIONS} />}
        </Field>
        <Button
          variant="primary"
          loading={busy}
          disabled={!value.trim()}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              await api(`/api/jobs/${job.id}/location`, { method: "PUT", body: { locationText: value.trim(), countryCode: code } });
              toast("Location confirmed");
              setEditing(false);
              onSaved();
            } catch (e) {
              setErr(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Confirm location
        </Button>
        {job.locationConfirmed && <Button onClick={() => setEditing(false)}>Cancel</Button>}
      </div>
      {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
    </Section>
  );
}

function JobDetails({ data }: { data: Workspace }) {
  const { job, jdVersion } = data;
  const m = job.metadata;
  return (
    <Section title="Job details">
      <KeyValue
        items={[
          { label: "Source", value: job.source === "url" ? "Imported from URL" : job.source === "discover" ? "Discover" : "Pasted text" },
          {
            label: "Source URL",
            value: job.sourceUrl ? (
              <a className="break-all text-indigo-700 underline" href={job.sourceUrl} target="_blank" rel="noreferrer noopener">
                {job.sourceUrl}
              </a>
            ) : null,
          },
          { label: "Retrieved", value: jdVersion ? `${formatDate(jdVersion.retrievedAt ?? jdVersion.createdAt, true)} (JD v${jdVersion.version})` : null },
          { label: "Work model", value: job.workModel },
          { label: "Seniority", value: job.seniority },
          { label: "Language", value: job.language },
          { label: "Industry", value: m.industry ?? null },
          { label: "Experience", value: m.experienceRequired ?? null },
          { label: "Compensation", value: m.compensation ?? "Not stated" },
          { label: "Visa / sponsorship", value: m.visaSponsorship ?? "Not stated" },
          { label: "Deadline", value: m.deadline ?? "Not stated" },
          { label: "Extracted", value: m.extractedAt ? `${formatDate(m.extractedAt, true)}${m.extractionModel ? ` · ${m.extractionModel}` : ""}` : "Not yet" },
        ]}
      />
      {!!m.responsibilities?.length && (
        <div className="mt-3">
          <h3 className="text-sm font-semibold text-slate-800">Responsibilities</h3>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-700">
            {m.responsibilities.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {!!m.ambiguities?.length && (
        <div className="mt-3">
          <Notice tone="amber" title="Ambiguities">
            <ul className="list-disc pl-5">
              {m.ambiguities.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
      <p className="mt-2 text-xs text-slate-500">Match legend: {Object.values(MATCH_LABEL).join(" · ")}.</p>
    </Section>
  );
}

function EditJobDialog({ data, onClose, onSaved }: { data: Workspace; onClose: () => void; onSaved: () => void }) {
  const { job } = data;
  const [f, setF] = useState({
    title: job.title,
    companyName: job.companyName ?? "",
    workModel: job.workModel ?? "",
    seniority: job.seniority ?? "",
    language: job.language ?? "",
    compensation: job.metadata.compensation ?? "",
    deadline: job.metadata.deadline ?? "",
    visaSponsorship: job.metadata.visaSponsorship ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Dialog
      open
      onClose={onClose}
      title="Edit job details"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!f.title.trim()}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                await api(`/api/jobs/${job.id}`, {
                  method: "PATCH",
                  body: { title: f.title.trim(), companyName: f.companyName.trim() || null, workModel: f.workModel || null, seniority: f.seniority || null, language: f.language || null, compensation: f.compensation || null, deadline: f.deadline || null, visaSponsorship: f.visaSponsorship || null },
                });
                toast("Job updated");
                onSaved();
              } catch (e) {
                setErr(errorMessage(e));
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" required className="sm:col-span-2">{(id) => <Input id={id} value={f.title} onChange={set("title")} />}</Field>
        <Field label="Company">{(id) => <Input id={id} value={f.companyName} onChange={set("companyName")} />}</Field>
        <Field label="Work model">
          {(id) => <Select id={id} value={f.workModel} onChange={set("workModel")} options={[{ value: "", label: "Not stated" }, { value: "remote", label: "Remote" }, { value: "hybrid", label: "Hybrid" }, { value: "onsite", label: "On-site" }]} />}
        </Field>
        <Field label="Seniority">{(id) => <Input id={id} value={f.seniority} onChange={set("seniority")} />}</Field>
        <Field label="Language">{(id) => <Input id={id} value={f.language} onChange={set("language")} />}</Field>
        <Field label="Compensation (as stated)">{(id) => <Input id={id} value={f.compensation} onChange={set("compensation")} />}</Field>
        <Field label="Deadline (as stated)">{(id) => <Input id={id} value={f.deadline} onChange={set("deadline")} />}</Field>
        <Field label="Visa / sponsorship (as stated)" className="sm:col-span-2">{(id) => <Input id={id} value={f.visaSponsorship} onChange={set("visaSponsorship")} />}</Field>
      </div>
      <p className="mt-2 text-xs text-slate-500">Edited fields are kept when requirements are re-extracted. Location is confirmed separately.</p>
      {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
    </Dialog>
  );
}

type AnalysisData = NonNullable<Workspace["analysis"]>;

const SEGMENTS: { key: string; label: string; cls: string }[] = [
  { key: "supported", label: "Supported", cls: "bg-emerald-500" },
  { key: "partial", label: "Partial", cls: "bg-amber-400" },
  { key: "none", label: "No evidence", cls: "bg-rose-300" },
  { key: "contradicted", label: "Contradicted", cls: "bg-red-600" },
  { key: "unknown", label: "Unknown", cls: "bg-slate-200" },
];

/** The answer first: job fit, the recommendation, and how your evidence covers the requirements. */
function Verdict({
  analysis,
  thresholds,
  elig,
  eligCounts,
  blockers,
  outdatedJd,
  actions,
}: {
  analysis: AnalysisData;
  thresholds: { strong: number; stretch: number; coverageWarning: number };
  elig: AnalysisData["eligibility"];
  eligCounts: { meets: number; unknown: number; does_not_meet: number };
  blockers: number;
  outdatedJd: boolean;
  actions: React.ReactNode;
}) {
  const counts = analysis.config.fit?.counts ?? {};
  const total = SEGMENTS.reduce((n, s) => n + (counts[s.key] ?? 0), 0);
  const fit = analysis.fitScore;
  const band = fit === null ? null : fit >= thresholds.strong ? "Strong fit" : fit >= thresholds.stretch ? "Stretch" : "Lower fit";
  const lowCoverage = analysis.assessmentCoverage !== null && analysis.assessmentCoverage < thresholds.coverageWarning;
  const kw = analysis.keywordCoverage;
  const bandTone = fit === null ? "text-slate-400" : fit >= thresholds.strong ? "text-emerald-600" : fit >= thresholds.stretch ? "text-amber-600" : "text-rose-600";
  const bandChip = fit === null ? "bg-slate-100 text-slate-700" : fit >= thresholds.strong ? "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200" : fit >= thresholds.stretch ? "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200" : "bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-200";
  return (
    <section aria-labelledby="verdict-h" className="rounded-xl border border-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
        <h2 id="verdict-h" className="flex items-center gap-1.5 text-[13px] font-medium text-slate-900">
          Fit verdict
          <InfoTip label="About the fit verdict">
            Job fit, assessment coverage, eligibility and keyword coverage are separate measures. They are decision aids with thresholds you can change in Settings (strong ≥ {thresholds.strong}%, stretch ≥ {thresholds.stretch}%), not a prediction of being hired. You can apply regardless.
          </InfoTip>
          <StaleBadge stale={analysis.stale} />
        </h2>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>

      {(analysis.stale || outdatedJd) && (
        <div className="px-5 pt-4">
          {analysis.stale ? (
            <Notice tone="amber" title="Inputs changed since this analysis">
              Your evidence, the job description, the confirmed location or the requirements changed. The previous results are kept. Use “Rerun matching” (AI) or “Recalculate” (no AI) when ready.
            </Notice>
          ) : (
            <Notice tone="amber">This analysis was made for an earlier JD version. Rerun matching to analyse the current version.</Notice>
          )}
        </div>
      )}

      <div className="grid gap-8 px-5 py-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
            <p className={cx("tabular text-[56px] font-semibold leading-none tracking-tight", bandTone)}>
              {fit === null ? "—" : `${Math.round(fit)}`}
              {fit !== null && <span className="ml-0.5 text-[28px] font-medium opacity-60">%</span>}
            </p>
            <div className="pb-1">
              <p className="flex items-center gap-2 text-[13px] text-slate-500">
                Job fit
                {band && <span className={cx("rounded-md px-1.5 py-0.5 text-[11.5px] font-medium", bandChip)}>{band}</span>}
              </p>
              {analysis.recommendation && (
                <p className="mt-0.5 text-[17px] font-semibold tracking-tight text-slate-900">{analysis.recommendation}</p>
              )}
            </div>
          </div>
          {fit === null && <p className="mt-2 text-[13px] text-slate-600">No requirement could be assessed against your approved evidence. Add or approve evidence in your Career profile, or set match states by hand.</p>}
          {analysis.recommendationReason && <p className="mt-3 max-w-[62ch] text-[14px] leading-relaxed text-slate-700">{analysis.recommendationReason}</p>}

          {total > 0 && (
            <div className="mt-6">
              <p className="mb-2 text-[12px] text-slate-500">
                How your evidence covers the <span className="tabular">{total}</span> requirements
              </p>
              <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label={SEGMENTS.filter((s) => counts[s.key]).map((s) => `${counts[s.key]} ${s.label.toLowerCase()}`).join(", ")}>
                {SEGMENTS.filter((s) => counts[s.key]).map((s) => (
                  <span key={s.key} className={cx("h-full first:rounded-l-full last:rounded-r-full", s.cls)} style={{ flexGrow: counts[s.key] }} />
                ))}
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-600">
                {SEGMENTS.filter((s) => counts[s.key]).map((s) => (
                  <li key={s.key} className="flex items-center gap-1.5">
                    <span aria-hidden className={cx("h-2 w-2 rounded-full", s.cls)} />
                    <span className="tabular font-medium text-slate-900">{counts[s.key]}</span> {s.label.toLowerCase()}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <dl className="flex flex-col divide-y divide-indigo-100 self-start rounded-lg bg-indigo-50/60 px-4 text-[13px]">
          <div className="py-3">
            <dt className="flex items-center gap-1 text-slate-500">
              Assessment coverage
              <InfoTip label="About assessment coverage">
                Share of requirement weight that could be judged from your approved evidence. Unknown or unassessable requirements are left out of job fit. Below {thresholds.coverageWarning}% the fit score is low-confidence.
              </InfoTip>
            </dt>
            <dd className="tabular mt-0.5 text-[15px] font-semibold text-slate-900">{pct(analysis.assessmentCoverage)}</dd>
            {lowCoverage && <dd className="mt-0.5 text-[12px] text-amber-800">Low confidence: document more evidence or verify unknowns.</dd>}
          </div>
          <div className="py-3">
            <dt className="flex items-center gap-1 text-slate-500">
              Eligibility
              <InfoTip label="About eligibility">Explicit hard conditions only, such as work authorisation. Unknown is neither a rejection nor a confirmation.</InfoTip>
            </dt>
            <dd className={cx("mt-0.5 text-[15px] font-semibold", blockers ? "text-red-700" : "text-slate-900")}>
              {elig.length ? (blockers ? "Blocker found" : eligCounts.unknown ? "Unknowns to check" : "No blockers") : "No hard conditions"}
            </dd>
            {elig.length > 0 && (
              <dd className="tabular mt-0.5 text-[12px] text-slate-500">
                {eligCounts.meets} met, {eligCounts.unknown} unknown, {eligCounts.does_not_meet} not met
              </dd>
            )}
          </div>
          <div className="py-3">
            <dt className="flex items-center gap-1 text-slate-500">
              Keyword coverage
              <InfoTip label="About keyword coverage">Job terms found in the latest resume draft for this job, split into mandatory and preferred terms.</InfoTip>
            </dt>
            <dd className="tabular mt-0.5 text-[15px] font-semibold text-slate-900">{kw?.percent != null ? pct(kw.percent) : "No resume yet"}</dd>
            {kw && (
              <dd className="tabular mt-0.5 text-[12px] text-slate-500">
                {kw.matched} of {kw.total} terms, mandatory {kw.mandatory.matched}/{kw.mandatory.total}
              </dd>
            )}
          </div>
        </dl>
      </div>

      <p className="tabular border-t border-slate-100 px-5 py-2.5 text-[12px] text-slate-400">
        Analysis v{analysis.version}, {formatDate(analysis.createdAt, true)}. {analysis.model ? `Matched by ${analysis.model}` : "Manual match states, no AI"} ({analysis.config.kind === "ai" ? "AI matching" : analysis.config.kind === "rescore" ? "recalculated" : "manual"}).
      </p>
    </section>
  );
}
