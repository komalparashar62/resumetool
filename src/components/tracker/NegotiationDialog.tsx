"use client";
import { useState } from "react";
import { api, ApiError, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, CopyButton, Dialog, ErrorState, Field, FixtureLabel, LoadingState, Notice, StaleBadge, Textarea, formatDate, toast } from "@/components/ui";
import type { OfferRow } from "./OfferForm";

interface NegotiationArtifact {
  id: string;
  title: string;
  version: number;
  sections: { key: string; title: string; content: string; evidenceIds: string[] }[];
  assumptions: string[];
  unknowns: string[];
  warnings: string[];
  model: string | null;
  promptVersion: string | null;
  stale: boolean;
  inputVersion: { isFixture?: boolean; hasMarketNotes?: boolean; hasContractText?: boolean };
  createdAt: string;
}

/** AI negotiation plan for one offer (strategy, draft, questions, clauses to confirm — not legal advice). */
export function NegotiationDialog({ offer, onClose }: { offer: OfferRow | null; onClose: () => void }) {
  const list = useApi<{ artifacts: NegotiationArtifact[]; disclaimer: string }>(offer ? `/api/offers/${offer.id}/negotiation` : null);
  const [goals, setGoals] = useState("");
  const [market, setMarket] = useState("");
  const [contract, setContract] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const generate = async () => {
    if (!offer) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/offers/${offer.id}/negotiation`, { body: { goals: goals || null, marketNotes: market || null, contractText: contract || null } });
      toast("Negotiation plan generated");
      void list.mutate();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const notConfigured = error instanceof ApiError && error.code === "provider_not_configured";
  return (
    <Dialog open={!!offer} onClose={onClose} wide title={`Negotiation — ${offer?.label ?? ""}`}>
      <div className="flex flex-col gap-3">
        <Notice tone="amber">{list.data?.disclaimer ?? "This is not legal, tax or financial advice."} You review and send any message yourself — nothing is sent automatically.</Notice>
        <Field label="Your goals (optional)" hint="e.g. higher base, earlier review, remote days">{(id) => <Textarea id={id} value={goals} onChange={(e) => setGoals(e.target.value)} />}</Field>
        <Field label="Market notes you have (optional)" hint="Only figures you provide are used — no market data is invented.">{(id) => <Textarea id={id} value={market} onChange={(e) => setMarket(e.target.value)} />}</Field>
        <Field label="Contract text (optional)" hint="Pasted text is treated as untrusted data. Clauses needing professional confirmation are quoted from it.">{(id) => <Textarea id={id} value={contract} onChange={(e) => setContract(e.target.value)} className="min-h-[120px]" />}</Field>
        <div className="flex justify-end">
          <Button variant="primary" onClick={generate} loading={busy}>
            Generate negotiation plan
          </Button>
        </div>
        {error !== null && (
          <>
            <ErrorState title={notConfigured ? "AI provider not configured" : "Generation failed"} error={error instanceof Error ? error : new Error(errorMessage(error))} onRetry={notConfigured ? undefined : generate} />
            {notConfigured && <Notice tone="neutral">You can still compare offers, edit weights and keep your own negotiation notes in the offer’s Notes field.</Notice>}
          </>
        )}
        <h3 className="mt-2 text-sm font-semibold text-slate-900">Saved plans</h3>
        {list.isLoading && <LoadingState />}
        {list.error && <ErrorState error={list.error} onRetry={() => list.mutate()} />}
        {list.data && list.data.artifacts.length === 0 && <p className="text-sm text-slate-500">No plans generated yet.</p>}
        {list.data?.artifacts.map((a) => (
          <article key={a.id} className="rounded-md border border-slate-200 p-3">
            <header className="mb-2 flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold">
                {a.title} (v{a.version})
              </h4>
              <span className="text-xs text-slate-500">
                {formatDate(a.createdAt, true)} · {a.model} · {a.promptVersion}
              </span>
              <FixtureLabel isFixture={a.inputVersion?.isFixture} />
              <StaleBadge stale={a.stale} />
              {!a.inputVersion?.hasMarketNotes && <Badge>No market notes provided</Badge>}
            </header>
            {a.sections.map((s) => (
              <section key={s.key} className="mb-2">
                <div className="flex items-center justify-between">
                  <h5 className="text-sm font-medium text-slate-800">{s.title}</h5>
                  {s.key === "draft_message" && <CopyButton text={s.content} label="Copy draft" />}
                </div>
                <p className="whitespace-pre-wrap text-sm text-slate-700">{s.content || "—"}</p>
                {s.evidenceIds.length > 0 && <p className="text-xs text-slate-500">Linked approved evidence: {s.evidenceIds.length}</p>}
              </section>
            ))}
            {a.assumptions.length > 0 && <p className="text-xs text-slate-600">Assumptions: {a.assumptions.join("; ")}</p>}
            {a.unknowns.length > 0 && <p className="text-xs text-slate-600">Unknowns: {a.unknowns.join("; ")}</p>}
            {a.warnings.map((w) => (
              <p key={w} className="text-xs text-amber-800">
                {w}
              </p>
            ))}
          </article>
        ))}
      </div>
    </Dialog>
  );
}
