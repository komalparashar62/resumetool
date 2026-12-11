"use client";
import { useState } from "react";
import Link from "next/link";
import { api, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Section, Select, StaleBadge, formatDate, toast } from "@/components/ui";
import { PORTFOLIO_TYPES, PORTFOLIO_TYPE_LABEL, type PortfolioType } from "@/lib/portfolio/sections";
import { ActionError, ProviderNotice, WarningList } from "@/components/outreach/common";
import { ArtifactEditor } from "./ArtifactEditor";

interface ListData {
  items: { rootId: string; versions: number; latest: { id: string; type: string; title: string; version: number; redactionApproved: boolean; stale: boolean; createdAt: string; model: string | null } }[];
  projects: { id: string; name: string; projectStatus: string | null; claimableStage: string | null; confidentiality: string; hasOutcome: boolean }[];
  defaultSensitiveTerms: string[];
}

export function PortfolioStudio({ aiConfigured }: { aiConfigured: boolean }) {
  const { data, error, isLoading, mutate } = useApi<ListData>("/api/portfolio");
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [type, setType] = useState<PortfolioType>("case_study");
  const [audience, setAudience] = useState("");
  const [busy, setBusy] = useState<"ai" | "manual" | null>(null);
  const [genError, setGenError] = useState<unknown>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);

  const create = async (mode: "ai" | "manual") => {
    setBusy(mode);
    setGenError(null);
    setWarnings([]);
    try {
      const r = await api<any>("/api/portfolio", { body: { projectIds, type, mode, audience: audience || null } });
      setWarnings(r.artifact.warnings ?? []);
      toast(mode === "ai" ? "Draft generated — review it, then complete the confidentiality review" : "Draft built from your project fields");
      mutate();
      setSelected(r.artifact.id);
    } catch (e) {
      setGenError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader title="Portfolio studio" description="Case studies, one-page summaries, portfolio copy and presentation outlines from your approved projects. Product status is preserved and missing outcomes stay explicit." />
      {isLoading && <LoadingState />}
      {!!error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-4">
            <Section title="Create">
              <div className="space-y-3">
                <ProviderNotice configured={aiConfigured} manual="Use 'Build from project fields' to create a draft directly from your approved project records, then edit it." />
                <fieldset>
                  <legend className="text-sm font-medium text-slate-700">Approved projects</legend>
                  {data.projects.length ? (
                    <ul className="mt-1 space-y-1.5">
                      {data.projects.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-2">
                          <Checkbox label={p.name} checked={projectIds.includes(p.id)} onChange={(v) => setProjectIds((s) => (v ? [...s, p.id] : s.filter((x) => x !== p.id)))} />
                          <Badge title="Highest stage that may be claimed">Status: {p.claimableStage ?? p.projectStatus ?? "unknown"}</Badge>
                          {p.confidentiality === "confidential" && <Badge tone="red">Confidential</Badge>}
                          {!p.hasOutcome && <Badge tone="amber">No outcome recorded</Badge>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState title="No approved projects" description="Approve at least one project in your Career profile." action={<Link className="text-sm text-indigo-700 underline" href="/profile?tab=projects">Open Career profile</Link>} />
                  )}
                </fieldset>
                <Field label="Format">{(id) => <Select id={id} value={type} onChange={(e) => setType(e.target.value as PortfolioType)} options={PORTFOLIO_TYPES.map((t) => ({ value: t, label: PORTFOLIO_TYPE_LABEL[t] }))} />}</Field>
                <Field label="Audience (optional)" hint="e.g. fintech hiring managers">
                  {(id) => <Input id={id} value={audience} onChange={(e) => setAudience(e.target.value)} />}
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" onClick={() => create("ai")} loading={busy === "ai"} disabled={!aiConfigured || !projectIds.length || !!busy}>
                    Generate draft
                  </Button>
                  <Button onClick={() => create("manual")} loading={busy === "manual"} disabled={!projectIds.length || !!busy}>
                    Build from project fields
                  </Button>
                </div>
                <ActionError error={genError} onRetry={() => create("ai")} manual="Use 'Build from project fields' instead — it needs no AI provider." />
                <WarningList title="Removed claims beyond product status" items={warnings} />
              </div>
            </Section>
            <Section title="Saved portfolio items">
              {!data.items.length ? (
                <EmptyState title="Nothing yet" description="Select projects and create your first draft." />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.items.map((it) => (
                    <li key={it.rootId}>
                      <button type="button" onClick={() => setSelected(it.latest.id)} className={`w-full px-2 py-2 text-left text-sm hover:bg-slate-50 ${selected === it.latest.id ? "bg-indigo-50" : ""}`} aria-current={selected === it.latest.id ? "true" : undefined}>
                        <span className="font-medium text-slate-900">{it.latest.title}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                          {PORTFOLIO_TYPE_LABEL[it.latest.type as PortfolioType]} · v{it.latest.version} · {formatDate(it.latest.createdAt)}
                          <Badge tone={it.latest.redactionApproved ? "green" : "amber"}>{it.latest.redactionApproved ? "Approved for export" : "Review pending"}</Badge>
                          <StaleBadge stale={it.latest.stale} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
          <div>
            {selected ? (
              <ArtifactEditor
                key={selected}
                id={selected}
                onSelect={setSelected}
                onChanged={() => mutate()}
                onDeleted={() => {
                  setSelected(null);
                  mutate();
                }}
              />
            ) : (
              <EmptyState title="Select or create a portfolio item" description="You can edit every section, review sensitive terms and export once you approve the redacted version." />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
