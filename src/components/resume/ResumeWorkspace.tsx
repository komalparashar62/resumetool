"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Button, EmptyState, ErrorState, Field, FixtureLabel, LoadingState, Notice, Section, Select, StaleBadge, TaskStatusBadge, cx, formatDate, toast } from "@/components/ui";
import { ResumeVersionView } from "./ResumeVersionView";
import { ResumeStatusBadge, SOURCE_LABEL, type AiStatus, type LocaleOption, type VersionSummary } from "./shared";

interface Overview {
  job: { id: string; title: string; companyName: string | null; locationText: string | null; locationConfirmed: boolean; countryCode: string | null; resumeStatus: string };
  versions: VersionSummary[];
  ai: AiStatus;
  locales: LocaleOption[];
  suggestedLocale: string;
  analysis: { id: string; version: number; stale: boolean; requirements: number } | null;
}

/** Job workspace → Resume tab. */
export function ResumeWorkspace({ jobId, initialVersionId }: { jobId: string; initialVersionId?: string | null }) {
  const { data, error, isLoading, mutate } = useApi<Overview>(`/api/jobs/${jobId}/resumes`);
  const [selected, setSelected] = useState<string | null>(initialVersionId ?? null);
  const [locale, setLocale] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [genError, setGenError] = useState<unknown>(null);

  useEffect(() => {
    if (!data) return;
    if (!locale) setLocale(data.suggestedLocale);
    if ((!selected || !data.versions.some((v) => v.id === selected)) && data.versions.length) setSelected(data.versions[0].id);
  }, [data]);

  if (isLoading) return <LoadingState label="Loading resumes…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  const create = async (mode: "generate" | "assemble") => {
    setBusy(mode);
    setGenError(null);
    try {
      const r = await api<{ version: { id: string } }>(`/api/jobs/${jobId}/resumes`, { body: { mode, localeCode: locale || null } });
      toast(mode === "generate" ? "Resume draft generated" : "Resume assembled from approved facts");
      setSelected(r.version.id);
      await mutate();
    } catch (e) {
      setGenError(e);
      toast(errorMessage(e), "red");
      mutate();
    } finally {
      setBusy(null);
    }
  };
  const onVersionCreated = async (id: string) => {
    setSelected(id);
    await mutate();
  };

  const creator = (
    <div className="flex flex-wrap items-end gap-2">
      <Field label="Locale" className="min-w-[220px]" hint={!data.job.locationConfirmed ? "Location not confirmed — the generic profile is suggested." : undefined}>
        {(id) => <Select id={id} value={locale} onChange={(e) => setLocale(e.target.value)} options={data.locales.map((l) => ({ value: l.code, label: `${l.code} — ${l.name}` }))} />}
      </Field>
      <Button variant="primary" onClick={() => create("generate")} loading={busy === "generate"} disabled={!!busy || !data.ai.configured} title={data.ai.configured ? undefined : "AI provider not configured"}>
        Generate tailored draft (AI)
      </Button>
      <Button onClick={() => create("assemble")} loading={busy === "assemble"} disabled={!!busy}>
        Assemble from approved facts (no AI)
      </Button>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold text-slate-900">Resume</h2>
        <TaskStatusBadge status={data.job.resumeStatus} />
        {data.ai.isFixture && <FixtureLabel isFixture />}
      </div>
      {!data.ai.configured && (
        <Notice tone="amber" title="AI provider not configured">
          Tailored AI drafting, AI claim review and recruiter simulation need a provider (
          <Link className="underline" href="/settings?tab=providers">
            Settings → Providers
          </Link>
          ). You can still assemble a resume from your approved facts, edit it, validate it and export it.
        </Notice>
      )}
      {!data.job.locationConfirmed && <Notice tone="amber">Confirm the job location before country-specific export (Overview tab). Until then the generic safe profile is recommended.</Notice>}
      {!data.analysis && <Notice tone="blue">This job has not been analysed yet. A resume can still be built, but evidence will not be prioritised against the job&apos;s mandatory requirements and keyword coverage is unavailable.</Notice>}
      {data.analysis?.stale && <Notice tone="amber">The job analysis is stale (the JD or your evidence changed). Re-run the analysis for better evidence selection.</Notice>}
      {genError != null && <ErrorState error={genError} title="Resume could not be created (existing versions are unchanged)" />}

      {!data.versions.length ? (
        <EmptyState
          title="No resume for this job yet"
          description="Generate a tailored draft with AI or assemble one deterministically from your approved career facts. Every bullet cites approved evidence; nothing is invented."
          action={creator}
        />
      ) : (
        <>
          <Section title="Versions" description="Every generation, edit, regeneration and locale change is a separate version. Submitted versions are immutable." actions={creator}>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Resume versions</caption>
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th scope="col" className="px-2 py-2">Version</th>
                    <th scope="col" className="px-2 py-2">Status</th>
                    <th scope="col" className="px-2 py-2">Locale</th>
                    <th scope="col" className="px-2 py-2">Source</th>
                    <th scope="col" className="px-2 py-2">Issues</th>
                    <th scope="col" className="px-2 py-2">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.versions.map((v) => (
                    <tr key={v.id} className={cx("align-top", selected === v.id && "bg-indigo-50/60")}>
                      <td className="px-2 py-2">
                        <button type="button" className="font-medium text-indigo-700 underline" aria-current={selected === v.id ? "true" : undefined} onClick={() => setSelected(v.id)}>
                          v{v.version}
                        </button>{" "}
                        <StaleBadge stale={v.stale} />
                        {v.isFixture && <FixtureLabel isFixture />}
                      </td>
                      <td className="px-2 py-2">
                        <ResumeStatusBadge status={v.status} />
                      </td>
                      <td className="px-2 py-2">
                        {v.localeCode}
                        {v.localeRuleVersion != null && <span className="text-xs text-slate-500"> (rule v{v.localeRuleVersion})</span>}
                      </td>
                      <td className="px-2 py-2">{SOURCE_LABEL[v.source] ?? v.source}</td>
                      <td className="px-2 py-2">{v.blockingCount ? <span className="text-red-800">{v.blockingCount} blocking</span> : v.warningsCount ? `${v.warningsCount} warning(s)` : "None"}</td>
                      <td className="px-2 py-2">{formatDate(v.createdAt, true)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
          {selected && <ResumeVersionView key={selected} versionId={selected} onVersionCreated={onVersionCreated} onDeleted={() => { setSelected(null); mutate(); }} />}
        </>
      )}
    </div>
  );
}
