"use client";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, ErrorState, Field, Input, LoadingState, Notice, Section, StaleBadge, TagInput, Textarea, formatDate, toast } from "@/components/ui";
import { PORTFOLIO_TYPE_LABEL, type PortfolioType } from "@/lib/portfolio/sections";
import { REDACTED, countSensitive, normalizeTerms, redactionSegments } from "@/lib/portfolio/redaction";
import { EvidenceChips, WarningList } from "@/components/outreach/common";

interface Detail {
  artifact: any;
  history: { id: string; version: number; createdAt: string; model: string | null; redactionApproved: boolean }[];
  evidence: { id: string; claim: string; status: string }[];
  projects: { id: string; name: string; projectStatus: string | null; confidentiality: string }[];
  sensitiveMatchCount: number;
}

function Highlighted({ text, terms, redacted }: { text: string; terms: string[]; redacted: boolean }) {
  return (
    <p className="whitespace-pre-wrap text-sm text-slate-800">
      {redactionSegments(text, terms).map((s, i) =>
        s.sensitive ? (
          <mark key={i} className="rounded bg-amber-200 px-0.5 text-slate-900" title={redacted ? `Replaces “${s.text}”` : "Will be replaced with [REDACTED]"}>
            {redacted ? REDACTED : s.text}
            <span className="sr-only">{redacted ? ` (redacted term)` : ` (sensitive term, will be redacted)`}</span>
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </p>
  );
}

/** Edit sections (new version on save), confidentiality review with redaction preview, approval-gated exports. */
export function ArtifactEditor({ id, onSelect, onChanged, onDeleted }: { id: string; onSelect: (id: string) => void; onChanged: () => void; onDeleted: () => void }) {
  const { data, error, isLoading, mutate } = useApi<Detail>(`/api/portfolio/${id}`);
  const [title, setTitle] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [terms, setTerms] = useState<string[]>([]);
  const [showRedacted, setShowRedacted] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [delOpen, setDelOpen] = useState(false);

  useEffect(() => {
    if (!data) return;
    setTitle(data.artifact.title);
    setEdits(Object.fromEntries(data.artifact.sections.map((s: any) => [s.key, s.content])));
    setTerms(data.artifact.sensitiveTerms);
  }, [data?.artifact?.id, data?.artifact?.updatedAt]);

  const termsDirty = useMemo(() => data && JSON.stringify(normalizeTerms(terms)) !== JSON.stringify(data.artifact.sensitiveTerms), [terms, data]);
  if (isLoading) return <LoadingState label="Loading portfolio item…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const a = data.artifact;
  const dirty = title !== a.title || a.sections.some((s: any) => edits[s.key] !== s.content);
  const savedTerms: string[] = a.sensitiveTerms;
  const liveCount = countSensitive([title, ...a.sections.flatMap((s: any) => [s.title, edits[s.key] ?? s.content])], savedTerms);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const save = () =>
    run("save", async () => {
      const r = await api<Detail>(`/api/portfolio/${a.id}`, { method: "PATCH", body: { title, sections: a.sections.map((s: any) => ({ key: s.key, content: edits[s.key] ?? s.content })) } });
      toast(`Saved as version ${r.artifact.version}. Review the redaction again before exporting.`);
      onChanged();
      onSelect(r.artifact.id);
    });
  const saveTerms = () =>
    run("terms", async () => {
      await api(`/api/portfolio/${a.id}/redaction`, { method: "PUT", body: { sensitiveTerms: terms } });
      toast("Sensitive terms saved — approval reset");
      mutate();
      onChanged();
    });
  const approve = (approved: boolean) =>
    run("approve", async () => {
      await api(`/api/portfolio/${a.id}/redaction`, { body: { approved } });
      toast(approved ? "Redacted version approved — exports unlocked" : "Approval withdrawn");
      mutate();
      onChanged();
    });
  const remove = () =>
    run("delete", async () => {
      await api(`/api/portfolio/${a.id}`, { method: "DELETE" });
      setDelOpen(false);
      toast("Deleted");
      onDeleted();
    });

  const exportLink = (fmt: string, label: string) =>
    a.redactionApproved && !dirty ? (
      <a key={fmt} href={`/api/portfolio/${a.id}/export?format=${fmt}`} download className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50">
        {label}
      </a>
    ) : (
      <Button key={fmt} disabled title="Approve the redacted version first">
        {label}
      </Button>
    );

  return (
    <div className="space-y-4">
      <Section>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold text-slate-900">{PORTFOLIO_TYPE_LABEL[a.type as PortfolioType] ?? a.type}</h3>
          <Badge>Version {a.version}</Badge>
          <Badge tone={a.redactionApproved ? "green" : "amber"}>{a.redactionApproved ? "Redaction approved" : "Redaction not approved — export blocked"}</Badge>
          <StaleBadge stale={a.stale} />
          {a.model === "test-fixture" ? <Badge tone="red">TEST FIXTURE — not real AI output</Badge> : a.model ? <Badge tone="violet">AI: {a.model}</Badge> : <Badge>Built from project fields</Badge>}
        </div>
        <p className="mb-3 text-sm text-slate-600">
          Projects:{" "}
          {data.projects.map((p) => (
            <span key={p.id} className="mr-2">
              {p.name} (status: {p.projectStatus ?? "unknown"}
              {p.confidentiality === "confidential" ? ", confidential" : ""})
            </span>
          ))}
        </p>
        <WarningList title="Claims removed or flagged to preserve product status" items={a.warnings} />
        {a.unknowns.length > 0 && (
          <Notice tone="neutral" title="Missing information (left explicit)">
            <ul className="list-disc pl-5">
              {a.unknowns.map((u: string, i: number) => (
                <li key={i}>{u}</li>
              ))}
            </ul>
          </Notice>
        )}
        <div className="mt-3 space-y-3">
          <Field label="Title">{(fid) => <Input id={fid} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          {a.sections.map((s: any) => (
            <div key={s.key} className="space-y-1">
              <Field label={s.title}>{(fid) => <Textarea id={fid} value={edits[s.key] ?? ""} onChange={(e) => setEdits((x) => ({ ...x, [s.key]: e.target.value }))} className={a.type === "presentation_outline" ? "min-h-[110px]" : "min-h-[90px]"} />}</Field>
              <EvidenceChips ids={s.evidenceIds} evidence={data.evidence} />
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="primary" onClick={save} loading={busy === "save"} disabled={!dirty}>
            Save as new version
          </Button>
          <Button variant="ghost" onClick={() => setDelOpen(true)}>
            Delete
          </Button>
        </div>
        <p className="mt-2 text-xs text-slate-500">No screenshots or images are generated. A proposed design is never described as deployed.</p>
      </Section>

      <Section title="Confidentiality review" description="Sensitive terms are matched case-insensitively as whole words and replaced with [REDACTED] in every export. Exports stay blocked until you approve the redacted version.">
        <div className="space-y-3">
          <Field label="Sensitive terms" hint="Comma-separated. Prefilled from Settings → Privacy and the names of confidential projects.">
            {(fid) => <TagInput id={fid} value={terms} onChange={setTerms} placeholder="e.g. client name, internal code name" />}
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={saveTerms} loading={busy === "terms"} disabled={!termsDirty}>
              Save terms
            </Button>
            <span className="text-sm text-slate-600">{liveCount} occurrence(s) will be redacted.</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="font-medium text-slate-700">Preview:</span>
            <label className="inline-flex items-center gap-1">
              <input type="radio" name={`prev-${a.id}`} checked={showRedacted} onChange={() => setShowRedacted(true)} /> Redacted
            </label>
            <label className="inline-flex items-center gap-1">
              <input type="radio" name={`prev-${a.id}`} checked={!showRedacted} onChange={() => setShowRedacted(false)} /> Highlight original terms
            </label>
          </div>
          <div className="max-h-96 space-y-3 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-3" aria-label="Redaction preview">
            <Highlighted text={title} terms={savedTerms} redacted={showRedacted} />
            {a.sections.map((s: any) => (
              <div key={s.key}>
                <p className="text-xs font-semibold uppercase text-slate-500">{s.title}</p>
                <Highlighted text={edits[s.key] ?? s.content} terms={savedTerms} redacted={showRedacted} />
              </div>
            ))}
          </div>
          {dirty && <Notice tone="amber">You have unsaved edits. Save them as a new version, then approve the redaction for that version.</Notice>}
          {termsDirty && <Notice tone="amber">Save your term changes before approving — the preview uses the saved terms.</Notice>}
          <div className="flex flex-wrap gap-2">
            {a.redactionApproved ? (
              <Button onClick={() => approve(false)} loading={busy === "approve"}>
                Withdraw approval
              </Button>
            ) : (
              <Button variant="primary" onClick={() => approve(true)} loading={busy === "approve"} disabled={dirty || !!termsDirty}>
                Approve redacted version
              </Button>
            )}
            {exportLink("md", a.type === "presentation_outline" ? "Export outline (.md)" : "Export Markdown")}
            {exportLink("docx", "Export DOCX")}
            {exportLink("pdf", "Export PDF")}
          </div>
        </div>
      </Section>

      <Section title="Version history">
        <ol className="space-y-1 text-sm">
          {data.history.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => onSelect(h.id)} className={h.id === a.id ? "font-semibold text-indigo-700" : "text-slate-700 underline"} aria-current={h.id === a.id ? "true" : undefined}>
                Version {h.version}
              </button>
              <span className="text-slate-500">{formatDate(h.createdAt, true)}</span>
              {h.redactionApproved && <Badge tone="green">Approved</Badge>}
            </li>
          ))}
        </ol>
      </Section>
      <ConfirmDialog open={delOpen} onClose={() => setDelOpen(false)} onConfirm={remove} loading={busy === "delete"} danger title="Delete portfolio item" confirmLabel="Delete" impact={`All ${data.history.length} version(s) will be deleted. Your projects and evidence are not affected.`} />
    </div>
  );
}
