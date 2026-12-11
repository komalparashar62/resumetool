"use client";
import { useEffect, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, CopyButton, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Section, Select, StaleBadge, Textarea, formatDate, toast } from "@/components/ui";
import { ActionError, EvidenceChips, ProviderNotice, WarningList } from "@/components/outreach/common";

const LIMITS: Record<string, number> = { headline: 220, about: 2600, experience: 2000 };
const limitFor = (key: string) => (key.startsWith("headline") ? LIMITS.headline : key === "about" ? LIMITS.about : LIMITS.experience);

function Editor({ id, onSaved }: { id: string; onSaved: (newId: string) => void }) {
  const { data, error, isLoading, mutate } = useApi<{ artifact: any; evidence: { id: string; claim: string; status: string }[] }>(`/api/linkedin/${id}`);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (data) setEdits(Object.fromEntries(data.artifact.sections.map((s: any) => [s.key, s.content])));
  }, [data?.artifact?.id]);
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const a = data.artifact;
  const dirty = a.sections.some((s: any) => edits[s.key] !== s.content);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<any>(`/api/linkedin/${a.id}`, { method: "PATCH", body: { sections: a.sections.map((s: any) => ({ key: s.key, content: edits[s.key] ?? s.content })) } });
      toast(`Saved as version ${r.artifact.version}`);
      onSaved(r.artifact.id);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section
      title={a.title}
      description={`Version ${a.version} · ${formatDate(a.createdAt, true)}`}
      actions={
        <>
          <StaleBadge stale={a.stale} />
          {a.model === "test-fixture" ? <Badge tone="red">TEST FIXTURE — not real AI output</Badge> : a.model ? <Badge tone="violet">AI: {a.model}</Badge> : <Badge>Manual draft</Badge>}
        </>
      }
    >
      <div className="space-y-4">
        <WarningList items={a.warnings} />
        {a.unknowns.length > 0 && (
          <Notice tone="neutral" title="Missing information">
            <ul className="list-disc pl-5">
              {a.unknowns.map((u: string, i: number) => (
                <li key={i}>{u}</li>
              ))}
            </ul>
          </Notice>
        )}
        {a.sections.map((s: any) => {
          const val = edits[s.key] ?? "";
          const lim = limitFor(s.key);
          return (
            <div key={s.key} className="space-y-1">
              <Field label={s.title} hint={`${[...val].length}/${lim} characters (LinkedIn limit)`} error={[...val].length > lim ? `Over LinkedIn's ${lim}-character limit by ${[...val].length - lim}` : null}>
                {(fid) => <Textarea id={fid} value={val} onChange={(e) => setEdits((x) => ({ ...x, [s.key]: e.target.value }))} className={s.key.startsWith("headline") ? "min-h-[50px]" : "min-h-[120px]"} />}
              </Field>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <EvidenceChips ids={s.evidenceIds} evidence={data.evidence} />
                <CopyButton text={val} />
              </div>
            </div>
          );
        })}
        <div className="flex gap-2">
          <Button variant="primary" onClick={save} loading={busy} disabled={!dirty}>
            Save as new version
          </Button>
          {dirty && (
            <Button variant="ghost" onClick={() => setEdits(Object.fromEntries(a.sections.map((s: any) => [s.key, s.content])))}>
              Discard edits
            </Button>
          )}
        </div>
      </div>
    </Section>
  );
}

export function LinkedInStudio({ aiConfigured }: { aiConfigured: boolean }) {
  const { data, error, isLoading, mutate } = useApi<{ versions: any[] }>("/api/linkedin");
  const [targetRole, setTargetRole] = useState("");
  const [tone, setTone] = useState("professional");
  const [count, setCount] = useState("3");
  const [busy, setBusy] = useState<"ai" | "manual" | null>(null);
  const [genError, setGenError] = useState<unknown>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const current = selected ?? data?.versions[0]?.id ?? null;

  const create = async (mode: "ai" | "manual") => {
    setBusy(mode);
    setGenError(null);
    try {
      const r = await api<any>("/api/linkedin", { body: { mode, targetRole: targetRole || null, tone, headlineCount: Number(count) } });
      toast(mode === "ai" ? "Drafts generated from your approved evidence" : "Manual draft created from your approved profile");
      await mutate();
      setSelected(r.artifact.id);
    } catch (e) {
      setGenError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader title="LinkedIn optimiser" description="Headline options, an About draft and per-experience drafts grounded in approved evidence. CareerOS never posts to LinkedIn — copy what you want and paste it yourself." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="space-y-4">
          <Section title="Generate">
            <div className="space-y-3">
              <ProviderNotice configured={aiConfigured} manual="Create a manual draft prefilled from your approved headline, summary and experience descriptions, then edit and copy it." />
              <Field label="Target role (optional)" hint="Defaults to the target roles in your preferences.">
                {(id) => <Input id={id} value={targetRole} onChange={(e) => setTargetRole(e.target.value)} />}
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tone">{(id) => <Select id={id} value={tone} onChange={(e) => setTone(e.target.value)} options={["professional", "warm", "concise", "bold"].map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))} />}</Field>
                <Field label="Headline options">{(id) => <Select id={id} value={count} onChange={(e) => setCount(e.target.value)} options={["2", "3", "4", "5"].map((v) => ({ value: v, label: v }))} />}</Field>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => create("ai")} loading={busy === "ai"} disabled={!aiConfigured || !!busy}>
                  Generate drafts
                </Button>
                <Button onClick={() => create("manual")} loading={busy === "manual"} disabled={!!busy}>
                  Start manual draft
                </Button>
              </div>
              <ActionError error={genError} onRetry={() => create("ai")} manual="Use 'Start manual draft' instead." />
            </div>
          </Section>
          <Section title="Versions">
            {isLoading && <LoadingState />}
            {!!error && <ErrorState error={error} onRetry={() => mutate()} />}
            {data && !data.versions.length && <EmptyState title="No drafts yet" />}
            {data && data.versions.length > 0 && (
              <ul className="divide-y divide-slate-100 text-sm">
                {data.versions.map((v) => (
                  <li key={v.id}>
                    <button type="button" onClick={() => setSelected(v.id)} aria-current={current === v.id ? "true" : undefined} className={`w-full px-2 py-2 text-left hover:bg-slate-50 ${current === v.id ? "bg-indigo-50" : ""}`}>
                      Version {v.version} · {formatDate(v.createdAt, true)} {v.model ? "" : "(manual/edited)"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
        <div>{current ? <Editor key={current} id={current} onSaved={(id) => { mutate(); setSelected(id); }} /> : <EmptyState title="No draft selected" description="Generate drafts or start a manual draft." />}</div>
      </div>
    </div>
  );
}
