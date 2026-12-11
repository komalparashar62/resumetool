"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ButtonLink, EmptyState, ErrorState, Field, FixtureLabel, Input, LoadingState, Notice, Select, TaskStatusBadge, formatDate, toast } from "@/components/ui";
import { FindingItem, SourceCard, type FindingView, type SourceView } from "./SourceCard";
import { PasteSourcesForm } from "./PasteSourcesForm";

interface ResearchViewData {
  job: { id: string; title: string; companyName: string | null; researchStatus: string } | null;
  company: { id: string; name: string; domain: string | null; entityConfirmed: boolean; notes: string | null } | null;
  needsEntityConfirmation: boolean;
  versions: { id: string; version: number; status: string; createdAt: string; findingCount: number }[];
  current: null | {
    id: string;
    version: number;
    status: string;
    findings: FindingView[];
    sourceIds: string[];
    unknowns: string[];
    conflicts: { description: string; findingIds: string[] }[];
    manualNotes: string | null;
    error: string | null;
    model: string | null;
    createdAt: string;
    isFixture: boolean;
  };
  sources: SourceView[];
  sections: { key: string; label: string }[];
  searchConfigured: boolean;
  aiConfigured: boolean;
}

/** Company brief (FR-13) for a job (jobId) or a saved company (companyId). */
export function CompanyBrief({ jobId, companyId }: { jobId?: string; companyId?: string }) {
  const [versionId, setVersionId] = useState<string | null>(null);
  const baseUrl = jobId ? `/api/jobs/${jobId}/research` : `/api/companies/${companyId}`;
  const runUrl = jobId ? `/api/jobs/${jobId}/research` : `/api/companies/${companyId}/research`;
  const { data, error, isLoading, mutate } = useApi<ResearchViewData>(`${baseUrl}${versionId ? `?versionId=${versionId}` : ""}`);
  const [running, setRunning] = useState(false);
  const [showPaste, setShowPaste] = useState(false);

  const run = async (payload: Record<string, unknown>) => {
    setRunning(true);
    try {
      const r = await api<ResearchViewData & { version: { status: string; error: string | null } }>(runUrl, { method: "POST", body: payload });
      if (versionId) setVersionId(null); // switching back to the latest key refetches
      else await mutate(r, { revalidate: false });
      toast(r.version.status === "failed" ? "Research unavailable — see details" : r.version.status === "partial" ? "Research saved with limitations" : "Research updated", r.version.status === "failed" ? "red" : "green");
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setRunning(false);
    }
  };

  if (isLoading && !data) return <LoadingState label="Loading company research…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const cur = data.current;
  const unavailable = !cur || cur.status === "failed" || !data.searchConfigured;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Company research</h2>
          <p className="text-sm text-slate-600">
            {cur ? (
              <>
                Last researched {formatDate(cur.createdAt, true)} (version {cur.version}) · <TaskStatusBadge status={cur.status} /> <FixtureLabel isFixture={cur.isFixture} />
              </>
            ) : (
              "Not researched yet."
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {data.versions.length > 1 && (
            <Field label="Snapshot">
              {(id) => (
                <Select
                  id={id}
                  value={versionId ?? data.versions[0].id}
                  onChange={(e) => setVersionId(e.target.value === data.versions[0].id ? null : e.target.value)}
                  options={data.versions.map((v) => ({ value: v.id, label: `v${v.version} · ${formatDate(v.createdAt, true)} · ${v.status}` }))}
                />
              )}
            </Field>
          )}
          <Button variant="primary" loading={running} onClick={() => run({ refresh: true })}>
            {cur ? "Refresh research" : "Run research"}
          </Button>
          <Button onClick={() => setShowPaste((s) => !s)} aria-expanded={showPaste || unavailable}>
            Paste sources / add notes
          </Button>
        </div>
      </div>

      <EmployerIdentity data={data} jobId={jobId} onSaved={() => mutate()} />

      {!data.searchConfigured && (
        <Notice tone="amber" title="Web search unavailable">
          No web search provider is configured, so research cannot retrieve live sources. Paste public sources or add notes below, or{" "}
          <Link className="underline" href="/settings?tab=providers">
            configure a provider
          </Link>
          .
        </Notice>
      )}
      {cur?.status === "failed" && (
        <Notice tone="red" title="Research unavailable">
          {cur.error ?? "Research failed."} {data.versions.length > 1 ? "Earlier snapshots are kept — choose one above." : ""}
        </Notice>
      )}
      {cur?.status === "partial" && cur.error && <Notice tone="amber" title="Partial research">{cur.error}</Notice>}
      {running && <LoadingState label="Researching… this can take a minute." />}

      {(showPaste || unavailable) && (
        <section aria-labelledby="paste-h" className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 id="paste-h" className="mb-2 text-sm font-semibold text-slate-900">
            Add sources manually
          </h3>
          <PasteSourcesForm busy={running} onSubmit={(v) => run({ refresh: false, pastedSources: v.pastedSources.map((s) => ({ url: s.url || null, title: s.title || null, text: s.text })), manualNotes: v.manualNotes || null })} />
        </section>
      )}

      {!cur && !running && <EmptyState title="No research yet" description="Run research to build a sourced brief, or paste public sources if web search is unavailable." />}

      {cur && <Brief data={data} />}

      {jobId && <TeardownLinks jobId={jobId} />}
    </div>
  );
}

function Brief({ data }: { data: ResearchViewData }) {
  const cur = data.current!;
  const bySection = data.sections.map((s) => ({ ...s, items: cur.findings.filter((f) => f.section === s.key) })).filter((s) => s.items.length);
  const other = cur.findings.filter((f) => !data.sections.some((s) => s.key === f.section));
  return (
    <>
      {cur.manualNotes && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">Your notes</h3>
          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{cur.manualNotes}</p>
        </section>
      )}
      {cur.findings.length === 0 && cur.status !== "failed" && <Notice tone="neutral">No AI findings in this snapshot. Sources and notes are listed below.</Notice>}
      {bySection.map((s) => (
        <section key={s.key} aria-labelledby={`sec-${s.key}`} className="rounded-lg border border-slate-200 bg-slate-50/50 p-4">
          <h3 id={`sec-${s.key}`} className="mb-2 text-sm font-semibold text-slate-900">
            {s.label}
          </h3>
          <ul className="flex flex-col gap-2">
            {s.items.map((f) => (
              <FindingItem key={f.id} finding={f} sources={data.sources} />
            ))}
          </ul>
        </section>
      ))}
      {other.length > 0 && (
        <section className="rounded-lg border border-slate-200 p-4">
          <h3 className="mb-2 text-sm font-semibold">Other findings</h3>
          <ul className="flex flex-col gap-2">
            {other.map((f) => (
              <FindingItem key={f.id} finding={f} sources={data.sources} />
            ))}
          </ul>
        </section>
      )}
      {cur.conflicts.length > 0 && (
        <section className="rounded-lg border border-red-200 bg-red-50/40 p-4">
          <h3 className="mb-2 text-sm font-semibold text-red-900">Conflicting sources</h3>
          <ul className="list-disc pl-5 text-sm text-slate-800">
            {cur.conflicts.map((c, i) => (
              <li key={i}>
                {c.description}
                {c.findingIds.length > 0 && <span className="text-slate-600"> — {c.findingIds.map((id) => cur.findings.find((f) => f.id === id)?.claim).filter(Boolean).join(" vs. ")}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {cur.unknowns.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Unknowns</h3>
          <ul className="list-disc pl-5 text-sm text-slate-700">
            {cur.unknowns.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        </section>
      )}
      <details className="rounded-lg border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">All sources ({data.sources.length})</summary>
        <div className="mt-2 flex flex-col gap-1.5">
          {data.sources.length ? data.sources.map((s, i) => <SourceCard key={s.id} source={s} index={i + 1} />) : <p className="text-sm text-slate-500">No sources in this snapshot.</p>}
        </div>
      </details>
    </>
  );
}

function EmployerIdentity({ data, jobId, onSaved }: { data: ResearchViewData; jobId?: string; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(data.company?.name ?? data.job?.companyName ?? "");
  const [domain, setDomain] = useState(data.company?.domain ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setName(data.company?.name ?? data.job?.companyName ?? "");
    setDomain(data.company?.domain ?? "");
  }, [data.company?.id, data.company?.name, data.company?.domain, data.job?.companyName]);
  const open = editing || data.needsEntityConfirmation;
  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (jobId) await api(`/api/jobs/${jobId}/research/company`, { method: "POST", body: { name, domain: domain || null, confirmed: true } });
      else await api(`/api/companies/${data.company!.id}`, { method: "PATCH", body: { name, domain: domain || null, confirmed: true } });
      toast("Employer confirmed");
      setEditing(false);
      onSaved();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="employer-h" className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="employer-h" className="text-sm font-semibold text-slate-900">
          Employer
        </h3>
        {!open && (
          <Button variant="ghost" onClick={() => setEditing(true)}>
            Edit identity
          </Button>
        )}
      </div>
      <p className="mt-1 text-sm text-slate-700">
        {data.company ? (
          <>
            {data.company.name} {data.company.domain ? <span className="text-slate-500">({data.company.domain})</span> : <span className="text-slate-500">(official domain not set)</span>}{" "}
            {data.company.entityConfirmed ? <Badge tone="green">Confirmed by you</Badge> : <Badge tone="amber">Not confirmed</Badge>}
          </>
        ) : (
          (data.job?.companyName ?? "Employer unknown")
        )}
      </p>
      {open && (
        <div className="mt-3">
          {data.needsEntityConfirmation && <p className="mb-2 text-sm text-amber-800">Confirm employer identity (domain) so research targets the right organisation and official sources rank first.</p>}
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label="Company name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
            <Field label="Official domain">{(id) => <Input id={id} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" />}</Field>
            <div className="flex gap-2">
              <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={save}>
                Confirm employer
              </Button>
              {editing && <Button onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
          </div>
          {err && (
            <p role="alert" className="mt-1 text-xs text-red-700">
              {err}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function TeardownLinks({ jobId }: { jobId: string }) {
  const { data, error, mutate } = useApi<{ teardowns: { id: string; title: string; updatedAt: string; stale: boolean; sectionCount: number }[] }>(`/api/teardowns?jobId=${jobId}`);
  return (
    <section aria-labelledby="teardown-h" className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id="teardown-h" className="text-sm font-semibold text-slate-900">
          Product teardowns for this job
        </h3>
        <ButtonLink href={`/companies/teardowns?jobId=${jobId}`}>New product teardown</ButtonLink>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => mutate()} />
      ) : !data ? (
        <LoadingState />
      ) : data.teardowns.length ? (
        <ul className="flex flex-col gap-1 text-sm">
          {data.teardowns.map((t) => (
            <li key={t.id}>
              <Link className="text-indigo-700 underline" href={`/companies/teardowns/${t.id}`}>
                {t.title}
              </Link>{" "}
              <span className="text-slate-500">· updated {formatDate(t.updatedAt)} · {t.sectionCount} sections written</span> {t.stale && <Badge tone="amber">Stale</Badge>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">No teardowns yet.</p>
      )}
    </section>
  );
}
