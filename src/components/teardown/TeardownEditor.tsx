"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, ErrorState, Field, FixtureLabel, LoadingState, Notice, StaleBadge, Textarea, formatDate, toast } from "@/components/ui";
import { SourceCard, type SourceView } from "@/components/research/SourceCard";

interface Section {
  key: string;
  title: string;
  content: string;
  sourceIds: string[];
  evidenceIds: string[];
  isHypothetical: boolean;
}
interface ViewData {
  teardown: { id: string; title: string; subject: string | null; sections: Section[]; assumptions: string[]; unknowns: string[]; warnings: string[]; stale: boolean; updatedAt: string; model: string | null; isFixture: boolean; inputVersion: { companyName?: string | null } };
  job: { id: string; title: string; companyName: string | null } | null;
  sources: SourceView[];
}

const PROPOSALS = new Set(["proposed_metrics", "opportunities", "prioritisation", "roadmap", "plan_30_60_90"]);

export function TeardownEditor({ id }: { id: string }) {
  const router = useRouter();
  const { data, error, isLoading, mutate } = useApi<ViewData>(`/api/teardowns/${id}`);
  const [confirm, setConfirm] = useState(false);
  if (isLoading && !data) return <LoadingState label="Loading teardown…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const t = data.teardown;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="text-sm text-slate-600">
          {data.job ? (
            <>
              For{" "}
              <Link className="text-indigo-700 underline" href={`/jobs/${data.job.id}/company`}>
                {data.job.companyName ?? "Unknown company"} — {data.job.title}
              </Link>
            </>
          ) : (
            "Job removed"
          )}{" "}
          · updated {formatDate(t.updatedAt, true)} <StaleBadge stale={t.stale} /> <FixtureLabel isFixture={t.isFixture} />
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50" href={`/api/teardowns/${id}/export?format=md`} download>
            Export Markdown
          </a>
          <a className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50" href={`/api/teardowns/${id}/export?format=txt`} download>
            Export plain text
          </a>
          <Button variant="danger" onClick={() => setConfirm(true)}>
            Delete
          </Button>
        </div>
      </div>
      <Notice tone="neutral">Observed sections may state only what the cited sources show. Metrics, opportunities, prioritisation, roadmap and the 30/60/90-day plan are hypotheses — not internal knowledge of the company.</Notice>
      {t.warnings.length > 0 && (
        <Notice tone="amber" title="Review needed">
          <ul className="list-disc pl-5">
            {t.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}
      {t.sections.map((s) => (
        <SectionCard key={s.key} teardownId={id} s={s} sources={data.sources} onChanged={(v) => mutate(v, { revalidate: false })} />
      ))}
      {(t.assumptions.length > 0 || t.unknowns.length > 0) && (
        <section className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2">
          <div>
            <h2 className="text-sm font-semibold">Assumptions</h2>
            <ul className="list-disc pl-5 text-sm text-slate-700">{t.assumptions.length ? t.assumptions.map((a, i) => <li key={i}>{a}</li>) : <li>None recorded</li>}</ul>
          </div>
          <div>
            <h2 className="text-sm font-semibold">Unknowns</h2>
            <ul className="list-disc pl-5 text-sm text-slate-700">{t.unknowns.length ? t.unknowns.map((a, i) => <li key={i}>{a}</li>) : <li>None recorded</li>}</ul>
          </div>
        </section>
      )}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="mb-2 text-sm font-semibold">Sources ({data.sources.length})</h2>
        <div className="flex flex-col gap-1.5">{data.sources.length ? data.sources.map((s, i) => <SourceCard key={s.id} source={s} index={i + 1} />) : <p className="text-sm text-slate-500">No sources. Observed sections are unverified.</p>}</div>
      </section>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        danger
        title="Delete teardown?"
        impact="The teardown and its edits are permanently deleted. Recorded sources remain in your research history."
        confirmLabel="Delete"
        onConfirm={async () => {
          try {
            await api(`/api/teardowns/${id}`, { method: "DELETE" });
            router.push("/companies/teardowns");
          } catch (e) {
            toast(errorMessage(e), "red");
          }
        }}
      />
    </div>
  );
}

function SectionCard({ teardownId, s, sources, onChanged }: { teardownId: string; s: Section; sources: SourceView[]; onChanged: (v: ViewData) => void }) {
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState(s.content);
  const [hyp, setHyp] = useState(s.isHypothetical);
  const [busy, setBusy] = useState<null | "save" | "regen">(null);
  useEffect(() => {
    setContent(s.content);
    setHyp(s.isHypothetical);
  }, [s.content, s.isHypothetical]);
  const proposal = PROPOSALS.has(s.key);
  const refs = s.sourceIds.map((id) => sources.findIndex((x) => x.id === id) + 1).filter((n) => n > 0);
  const label = s.isHypothetical ? (proposal ? "Hypothesis" : "Unverified / hypothetical") : "Observed (sourced)";
  const save = async () => {
    setBusy("save");
    try {
      onChanged(await api<ViewData>(`/api/teardowns/${teardownId}`, { method: "PATCH", body: { sections: [{ key: s.key, content, isHypothetical: hyp }] } }));
      setEditing(false);
      toast("Section saved");
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const regen = async () => {
    setBusy("regen");
    try {
      onChanged(await api<ViewData>(`/api/teardowns/${teardownId}/sections/${s.key}`, { method: "POST", body: {} }));
      toast(`${s.title} regenerated`);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  return (
    <section aria-labelledby={`td-${s.key}`} className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 id={`td-${s.key}`} className="text-base font-semibold text-slate-900">
            {s.title}
          </h2>
          <Badge tone={s.isHypothetical ? (proposal ? "violet" : "amber") : "green"}>{label}</Badge>
          <span className="text-xs text-slate-500">Sources: {refs.length ? refs.map((n) => `[${n}]`).join(" ") : "none"}</span>
        </div>
        <div className="flex gap-2">
          {!editing && <Button onClick={() => setEditing(true)}>Edit</Button>}
          <Button loading={busy === "regen"} onClick={regen}>
            Regenerate section
          </Button>
        </div>
      </div>
      {editing ? (
        <div className="flex flex-col gap-2">
          <Field label={`${s.title} content`}>{(id) => <Textarea id={id} rows={8} value={content} onChange={(e) => setContent(e.target.value)} />}</Field>
          {!proposal && <Checkbox label="Mark as hypothetical / unverified" checked={hyp} onChange={setHyp} disabled={!s.sourceIds.length} />}
          {!proposal && !s.sourceIds.length && <p className="text-xs text-slate-500">This section has no sources, so it stays labelled unverified.</p>}
          <div className="flex gap-2">
            <Button variant="primary" loading={busy === "save"} onClick={save}>
              Save section
            </Button>
            <Button
              onClick={() => {
                setEditing(false);
                setContent(s.content);
                setHyp(s.isHypothetical);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : s.content.trim() ? (
        <p className="whitespace-pre-wrap text-sm text-slate-800">{s.content}</p>
      ) : (
        <p className="text-sm text-slate-500">Empty — write it yourself or regenerate this section.</p>
      )}
    </section>
  );
}
