"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, EmptyState, ErrorState, Field, FixtureLabel, Input, LoadingState, Notice, Section, Select, StaleBadge, Table, formatDate, toast } from "@/components/ui";
import { ResumeStatusBadge, SOURCE_LABEL, type AiStatus, type LocaleOption, type VersionSummary } from "./shared";

interface Library {
  versions: (VersionSummary & { job: { id: string; title: string; companyName: string | null } | null })[];
  exports: { id: string; resumeVersionId: string; format: string; filename: string; size: number; validated: boolean; localeRuleVersion: number | null; createdAt: string; downloadUrl: string }[];
  ai: AiStatus;
  locales: LocaleOption[];
}

export function versionHref(v: { id: string; jobId: string | null }) {
  return v.jobId ? `/jobs/${v.jobId}/resume?v=${v.id}` : `/studio/resumes/${v.id}`;
}

/** Application Studio → Resume library: every version (job and base resumes), statuses and exports. */
export function ResumeLibrary() {
  const router = useRouter();
  const { data, error, isLoading, mutate } = useApi<Library>("/api/resumes");
  const [filter, setFilter] = useState("all");
  const [name, setName] = useState("Base resume");
  const [locale, setLocale] = useState("GENERIC");
  const [busy, setBusy] = useState<string | null>(null);
  if (isLoading) return <LoadingState label="Loading resume library…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  const create = async (mode: "generate" | "assemble") => {
    setBusy(mode);
    try {
      const r = await api<{ version: { id: string } }>("/api/resumes", { body: { mode, localeCode: locale, name } });
      toast("Base resume created");
      router.push(`/studio/resumes/${r.version.id}`);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const versions = data.versions.filter((v) => filter === "all" || (filter === "base" ? !v.jobId : filter === "job" ? !!v.jobId : v.status === filter));
  const byVersion = new Map(data.versions.map((v) => [v.id, v]));

  return (
    <div className="space-y-4">
      <Section title="Create a base resume" description="A general resume not tied to a job, built from your approved facts. Tailored resumes are created from each job's Resume tab.">
        {!data.ai.configured && <p className="mb-2 text-sm text-amber-800">AI provider not configured — use “Assemble from approved facts”.</p>}
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="Locale">{(id) => <Select id={id} value={locale} onChange={(e) => setLocale(e.target.value)} options={data.locales.map((l) => ({ value: l.code, label: `${l.code} — ${l.name}` }))} />}</Field>
          <Button variant="primary" onClick={() => create("generate")} loading={busy === "generate"} disabled={!!busy || !data.ai.configured}>
            Generate (AI)
          </Button>
          <Button onClick={() => create("assemble")} loading={busy === "assemble"} disabled={!!busy}>
            Assemble from approved facts
          </Button>
        </div>
      </Section>

      <Section
        title="All resume versions"
        actions={
          <Field label="Show">
            {(id) => (
              <Select
                id={id}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                options={[
                  { value: "all", label: "All" },
                  { value: "job", label: "Job resumes" },
                  { value: "base", label: "Base resumes" },
                  { value: "draft", label: "Drafts" },
                  { value: "validated", label: "Validated" },
                  { value: "ready", label: "Ready" },
                  { value: "submitted", label: "Submitted" },
                ]}
              />
            )}
          </Field>
        }
      >
        {!data.versions.length ? (
          <EmptyState title="No resumes yet" description="Create a base resume above or open a saved job and use its Resume tab." />
        ) : (
          <Table
            columns={[
              { key: "name", label: "Resume" },
              { key: "job", label: "Job" },
              { key: "status", label: "Status" },
              { key: "locale", label: "Locale" },
              { key: "source", label: "Source" },
              { key: "created", label: "Created" },
            ]}
            rows={versions.map((v) => ({
              __key: v.id,
              name: (
                <span>
                  <Link className="font-medium text-indigo-700 underline" href={versionHref(v)}>
                    v{v.version} · {v.name}
                  </Link>{" "}
                  <StaleBadge stale={v.stale} />
                  {v.isFixture && <FixtureLabel isFixture />}
                  {v.blockingCount > 0 && <Badge tone="red">{v.blockingCount} blocking</Badge>}
                </span>
              ),
              job: v.job ? `${v.job.title}${v.job.companyName ? ` — ${v.job.companyName}` : ""}` : <span className="text-slate-500">Base resume</span>,
              status: <ResumeStatusBadge status={v.status} />,
              locale: `${v.localeCode}${v.localeRuleVersion != null ? ` (v${v.localeRuleVersion})` : ""}`,
              source: SOURCE_LABEL[v.source] ?? v.source,
              created: formatDate(v.createdAt, true),
            }))}
            empty={<p className="p-3 text-sm text-slate-600">No versions match this filter.</p>}
          />
        )}
      </Section>

      <Section title="Exports" description="Every exported file is kept with its validation result and the locale rule version used.">
        <Table
          columns={[
            { key: "file", label: "File" },
            { key: "resume", label: "Resume version" },
            { key: "kind", label: "Type" },
            { key: "created", label: "Created" },
            { key: "dl", label: "Download" },
          ]}
          rows={data.exports.map((e) => {
            const v = byVersion.get(e.resumeVersionId);
            return {
              __key: e.id,
              file: <span className="break-all">{e.filename}</span>,
              resume: v ? (
                <Link className="text-indigo-700 underline" href={versionHref(v)}>
                  v{v.version} · {v.name}
                </Link>
              ) : (
                "—"
              ),
              kind: (
                <span className="flex flex-wrap gap-1">
                  <Badge>{e.format.toUpperCase()}</Badge>
                  {e.validated ? <Badge tone="green">Validated</Badge> : <Badge tone="amber">Draft</Badge>}
                  {e.localeRuleVersion != null && <Badge tone="neutral">rule v{e.localeRuleVersion}</Badge>}
                </span>
              ),
              created: formatDate(e.createdAt, true),
              dl: (
                <a className="text-indigo-700 underline" href={e.downloadUrl}>
                  Download
                </a>
              ),
            };
          })}
          empty={<Notice tone="neutral">No exports yet. Export from a resume version&apos;s Downloads tab.</Notice>}
        />
      </Section>
    </div>
  );
}
