"use client";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, ErrorState, Field, Input, LoadingState, Notice, Section, Select, Textarea, formatDate, toast } from "@/components/ui";
import type { Amount, Comparison, Factor } from "@/lib/offers/compare";
import type { OfferRow } from "./OfferForm";
import { money, numOrNull } from "./common";

interface ScenarioRow {
  id: string;
  name: string;
  offerIds: string[];
  baseCurrency: string;
  factors: Factor[];
  ratings: Record<string, Record<string, number | null>>;
  fx: Record<string, { rate: number; asOf: string; source: string; origin: "sourced" | "manual" }>;
  assumptions: { notes?: string | null; variablePayoutPercent?: Record<string, number | null> };
  updatedAt: string;
}

interface Draft {
  id: string | null;
  name: string;
  offerIds: string[];
  baseCurrency: string;
  factors: Factor[];
  ratings: Record<string, Record<string, number | null>>;
  manualRates: Record<string, { rate: string; asOf: string; note: string }>;
  notes: string;
  payout: Record<string, string>;
}

function draftFrom(s: ScenarioRow | null, defaults: Factor[], offers: OfferRow[]): Draft {
  if (!s) {
    const cur = offers.find((o) => o.currency)?.currency ?? "";
    return { id: null, name: "", offerIds: [], baseCurrency: cur, factors: defaults.map((f) => ({ ...f })), ratings: {}, manualRates: {}, notes: "", payout: {} };
  }
  const manualRates: Draft["manualRates"] = {};
  for (const [c, r] of Object.entries(s.fx ?? {})) if (r.origin === "manual") manualRates[c] = { rate: String(r.rate), asOf: r.asOf, note: r.source.replace(/^Manual: /, "").replace(/^Manual rate entered by user$/, "") };
  return {
    id: s.id,
    name: s.name,
    offerIds: s.offerIds,
    baseCurrency: s.baseCurrency,
    factors: s.factors.map((f) => ({ ...f })),
    ratings: s.ratings ?? {},
    manualRates,
    notes: s.assumptions?.notes ?? "",
    payout: Object.fromEntries(Object.entries(s.assumptions?.variablePayoutPercent ?? {}).map(([k, v]) => [k, v === null ? "" : String(v)])),
  };
}

function toBody(d: Draft) {
  const manualRates: Record<string, { rate: number; asOf: string; note: string | null }> = {};
  for (const [c, r] of Object.entries(d.manualRates)) {
    const rate = numOrNull(r.rate);
    if (rate !== null && rate > 0) manualRates[c] = { rate, asOf: r.asOf, note: r.note || null };
  }
  const ratings: Draft["ratings"] = {};
  for (const id of d.offerIds) ratings[id] = Object.fromEntries(d.factors.map((f) => [f.key, d.ratings[id]?.[f.key] ?? null]));
  return {
    name: d.name,
    offerIds: d.offerIds,
    baseCurrency: d.baseCurrency.trim().toUpperCase(),
    factors: d.factors,
    ratings,
    manualRates,
    assumptions: { notes: d.notes || null, variablePayoutPercent: Object.fromEntries(d.offerIds.map((id) => [id, numOrNull(d.payout[id] ?? "")])) },
  };
}

const amt = (a: Amount, cur: string | null) => (a.value === null ? <span className="text-slate-500" title={a.unknownReason ?? undefined}>Unknown{a.unknownReason ? ` — ${a.unknownReason}` : ""}</span> : money(a.value, cur));

function ComparisonTable({ comparison, offers }: { comparison: Comparison; offers: OfferRow[] }) {
  const base = comparison.baseCurrency;
  const rows: { label: string; render: (r: Comparison["rows"][number]) => React.ReactNode }[] = [
    { label: "Offer currency", render: (r) => r.offer.currency ?? "Unknown" },
    { label: "Annual base (native)", render: (r) => amt(r.offer.native.annualBase, r.offer.currency) },
    { label: `Guaranteed cash (${base})`, render: (r) => amt(r.offer.base.guaranteedCash, base) },
    { label: `Variable at target (${base})`, render: (r) => amt(r.offer.base.variableTarget, base) },
    { label: `Variable with your payout assumption (${base})`, render: (r) => amt(r.offer.base.variableExpected, base) },
    { label: `Equity — your estimate (${base})`, render: (r) => amt(r.offer.base.equityAnnual, base) },
    { label: `Total at target (${base})`, render: (r) => amt(r.offer.base.totalAtTarget, base) },
    { label: `Total with assumptions (${base})`, render: (r) => amt(r.offer.base.totalKnown, base) },
    {
      label: "Net estimate",
      render: (r) => (r.offer.netEstimate?.value !== null && r.offer.netEstimate?.value !== undefined ? (
        <span>
          {money(r.offer.netEstimate.value, r.offer.netEstimate.currency ?? null)} <Badge>Manual</Badge>
        </span>
      ) : (
        <span className="text-slate-500">Not entered (no tax rates are assumed)</span>
      )),
    },
    {
      label: "Exchange rate used",
      render: (r) =>
        r.offer.fx ? (
          <span>
            1 {r.offer.currency} = {r.offer.fx.rate} {base} · {r.offer.fx.asOf} · {r.offer.fx.source} <Badge tone={r.offer.fx.origin === "manual" ? "violet" : "blue"}>{r.offer.fx.origin === "manual" ? "Manual" : "Sourced"}</Badge> {r.offer.fx.stale && <Badge tone="amber">Stale</Badge>}
          </span>
        ) : r.offer.needsManualRate ? (
          <Badge tone="red">No rate — enter a manual rate</Badge>
        ) : r.offer.currency === base ? (
          "Same currency"
        ) : (
          "—"
        ),
    },
    { label: "Weighted score", render: (r) => (r.score.score === null ? <span className="text-slate-500">No score</span> : <strong>{r.score.score.toFixed(2)} / 5</strong>) },
    { label: "Factor coverage", render: (r) => (r.score.coverage === null ? "No weighted factors" : `${r.score.knownFactors.length} rated · ${Math.round(r.score.coverage * 100)}% of weight`) },
    { label: "Unrated factors", render: (r) => (r.score.missingFactors.length ? r.score.missingFactors.join(", ") : "None") },
  ];
  const meta = Object.fromEntries(offers.map((o) => [o.id, o]));
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Side-by-side offer comparison</caption>
        <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
          <tr>
            <th scope="col" className="px-2 py-2">Term</th>
            {comparison.rows.map((r) => (
              <th key={r.offer.offerId} scope="col" className="px-2 py-2">
                {r.offer.label}
                {meta[r.offer.offerId]?.deadline && <span className="block font-normal normal-case">Decide by {meta[r.offer.offerId].deadline}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.label} className="align-top">
              <th scope="row" className="px-2 py-2 font-medium text-slate-700">
                {row.label}
              </th>
              {comparison.rows.map((r) => (
                <td key={r.offer.offerId} className="px-2 py-2">
                  {row.render(r)}
                </td>
              ))}
            </tr>
          ))}
          {(["workModel", "leaveDays", "benefits", "probation", "notice", "relocation", "visa"] as const).map((k) => (
            <tr key={k} className="align-top">
              <th scope="row" className="px-2 py-2 font-medium text-slate-700">
                {{ workModel: "Work model", leaveDays: "Leave days", benefits: "Benefits", probation: "Probation", notice: "Notice", relocation: "Relocation", visa: "Visa" }[k]}
              </th>
              {comparison.rows.map((r) => (
                <td key={r.offer.offerId} className="whitespace-pre-wrap px-2 py-2">
                  {meta[r.offer.offerId]?.[k] ?? <span className="text-slate-500">Unknown</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Scenario editor: choose ≥2 offers, weights, ratings (1–5 or unknown), FX (dated or manual), assumptions; save/edit. */
export function ScenarioPanel({ offers }: { offers: OfferRow[] }) {
  const list = useApi<{ scenarios: ScenarioRow[]; defaultFactors: Factor[] }>("/api/offer-scenarios");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [result, setResult] = useState<{ comparison: Comparison } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ScenarioRow | null>(null);

  const startNew = () => {
    setDraft(draftFrom(null, list.data?.defaultFactors ?? [], offers));
    setResult(null);
    setError(null);
  };
  const open = async (s: ScenarioRow) => {
    setDraft(draftFrom(s, [], offers));
    setResult(null);
    setError(null);
    try {
      const r = await api<{ comparison: Comparison | null; warning: string | null }>(`/api/offer-scenarios/${s.id}`);
      if (r.comparison) setResult({ comparison: r.comparison });
      if (r.warning) setError(r.warning);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const nonBaseCurrencies = useMemo(() => {
    if (!draft) return [];
    const base = draft.baseCurrency.trim().toUpperCase();
    return [...new Set(offers.filter((o) => draft.offerIds.includes(o.id)).map((o) => o.currency).filter((c): c is string => !!c && c !== base))];
  }, [draft, offers]);
  const missing = new Set(result?.comparison.missingRates ?? []);

  useEffect(() => setResult(null), [draft?.baseCurrency]);

  const upd = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const canCompare = !!draft && draft.offerIds.length >= 2 && /^[A-Za-z]{3}$/.test(draft.baseCurrency.trim());

  const compare = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const { name: _n, ...body } = toBody(draft);
      setResult(await api<{ comparison: Comparison }>("/api/offers/compare", { body }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const body = toBody(draft);
      const r = draft.id ? await api<{ scenario: ScenarioRow; comparison: Comparison }>(`/api/offer-scenarios/${draft.id}`, { method: "PATCH", body }) : await api<{ scenario: ScenarioRow; comparison: Comparison }>("/api/offer-scenarios", { body });
      setDraft(draftFrom(r.scenario, [], offers));
      setResult({ comparison: r.comparison });
      toast("Scenario saved");
      void list.mutate();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!deleting) return;
    try {
      await api(`/api/offer-scenarios/${deleting.id}`, { method: "DELETE" });
      if (draft?.id === deleting.id) setDraft(null);
      setDeleting(null);
      void list.mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    }
  };

  return (
    <Section title="Compare offers" description="Weighted score = Σ(weight × rating) ÷ Σ(weights of factors you rated). Unknown ratings are excluded and shown as missing coverage. Exchange rates are dated reference rates or your own manual rate — never invented." actions={<Button onClick={startNew} disabled={offers.length < 2}>New scenario</Button>}>
      {offers.length < 2 && <Notice tone="neutral">Record at least two offers to compare them.</Notice>}
      {list.isLoading && <LoadingState />}
      {list.error && <ErrorState error={list.error} onRetry={() => list.mutate()} />}
      {list.data && list.data.scenarios.length > 0 && (
        <ul className="mb-4 flex flex-wrap gap-2">
          {list.data.scenarios.map((s) => (
            <li key={s.id} className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-sm">
              <button type="button" className="text-indigo-700 underline" onClick={() => open(s)}>
                {s.name}
              </button>
              <span className="text-xs text-slate-500">{formatDate(s.updatedAt)}</span>
              <button type="button" aria-label={`Delete scenario ${s.name}`} className="text-slate-500 hover:text-red-700" onClick={() => setDeleting(s)}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      {draft && (
        <div className="flex flex-col gap-4 rounded-md border border-slate-200 p-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Scenario name" required>{(id) => <Input id={id} value={draft.name} onChange={(e) => upd({ name: e.target.value })} />}</Field>
            <Field label="Base currency" hint="All cash values are converted into this currency">{(id) => <Input id={id} value={draft.baseCurrency} maxLength={3} onChange={(e) => upd({ baseCurrency: e.target.value.toUpperCase() })} />}</Field>
          </div>
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-slate-800">Offers (choose at least two)</legend>
            <div className="flex flex-wrap gap-3">
              {offers.map((o) => (
                <Checkbox key={o.id} label={`${o.label}${o.currency ? ` (${o.currency})` : ""}`} checked={draft.offerIds.includes(o.id)} onChange={(v) => upd({ offerIds: v ? [...draft.offerIds, o.id] : draft.offerIds.filter((x) => x !== o.id) })} />
              ))}
            </div>
          </fieldset>
          {nonBaseCurrencies.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-800">Exchange rates into {draft.baseCurrency || "base"}</legend>
              <p className="mb-2 text-xs text-slate-500">Leave empty to use a dated reference rate (ECB via Frankfurter) when available. A manual rate overrides it and is labelled manual. A manual rate is required when no reference rate exists.</p>
              <div className="flex flex-col gap-2">
                {nonBaseCurrencies.map((c) => {
                  const r = draft.manualRates[c] ?? { rate: "", asOf: "", note: "" };
                  const setR = (p: Partial<typeof r>) => upd({ manualRates: { ...draft.manualRates, [c]: { ...r, ...p } } });
                  return (
                    <div key={c} className="grid items-end gap-2 sm:grid-cols-4">
                      <p className="text-sm">
                        1 {c} = ? {draft.baseCurrency} {missing.has(c) && <Badge tone="red">Required — no rate available</Badge>}
                      </p>
                      <Field label={`Manual ${c}→${draft.baseCurrency} rate`}>{(id) => <Input id={id} type="number" min={0} step="any" value={r.rate} onChange={(e) => setR({ rate: e.target.value })} />}</Field>
                      <Field label="Rate date">{(id) => <Input id={id} type="date" value={r.asOf} onChange={(e) => setR({ asOf: e.target.value })} />}</Field>
                      <Field label="Source note">{(id) => <Input id={id} value={r.note} onChange={(e) => setR({ note: e.target.value })} placeholder="e.g. bank quote" />}</Field>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-slate-800">Factors and weights</legend>
            <div className="flex flex-col gap-2">
              {draft.factors.map((f, i) => (
                <div key={f.key} className="grid items-end gap-2 sm:grid-cols-[1fr_120px_auto]">
                  <Field label={`Factor ${i + 1}`}>{(id) => <Input id={id} value={f.label} onChange={(e) => upd({ factors: draft.factors.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />}</Field>
                  <Field label="Weight">{(id) => <Input id={id} type="number" min={0} max={100} step="any" value={String(f.weight)} onChange={(e) => upd({ factors: draft.factors.map((x, j) => (j === i ? { ...x, weight: numOrNull(e.target.value) ?? 0 } : x)) })} />}</Field>
                  <Button variant="ghost" onClick={() => upd({ factors: draft.factors.filter((_, j) => j !== i) })} aria-label={`Remove factor ${f.label}`}>
                    Remove
                  </Button>
                </div>
              ))}
              <div>
                <Button variant="ghost" onClick={() => upd({ factors: [...draft.factors, { key: `f_${Date.now().toString(36)}`, label: "New factor", weight: 1 }] })}>
                  + Add factor
                </Button>
              </div>
            </div>
          </fieldset>
          {draft.offerIds.length > 0 && draft.factors.length > 0 && (
            <fieldset className="overflow-x-auto">
              <legend className="mb-1 text-sm font-medium text-slate-800">Your ratings (1 = poor, 5 = excellent; Unknown is excluded)</legend>
              <table className="text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="px-2 py-1 text-left">Factor</th>
                    {draft.offerIds.map((id) => (
                      <th key={id} scope="col" className="px-2 py-1 text-left">
                        {offers.find((o) => o.id === id)?.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {draft.factors.map((f) => (
                    <tr key={f.key}>
                      <th scope="row" className="px-2 py-1 text-left font-normal">
                        {f.label} <span className="text-xs text-slate-500">(w {f.weight})</span>
                      </th>
                      {draft.offerIds.map((oid) => (
                        <td key={oid} className="px-2 py-1">
                          <Select
                            aria-label={`Rating of ${f.label} for ${offers.find((o) => o.id === oid)?.label}`}
                            value={draft.ratings[oid]?.[f.key] ? String(draft.ratings[oid][f.key]) : ""}
                            onChange={(e) => upd({ ratings: { ...draft.ratings, [oid]: { ...(draft.ratings[oid] ?? {}), [f.key]: e.target.value ? Number(e.target.value) : null } } })}
                            options={[{ value: "", label: "Unknown" }, ...[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))]}
                            className="w-28 py-1"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </fieldset>
          )}
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-slate-800">Assumptions</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {draft.offerIds.map((id) => {
                const o = offers.find((x) => x.id === id);
                if (!o?.bonus || o.bonus.type === "none" || o.bonus.guaranteed) return null;
                return <Field key={id} label={`Expected variable payout for ${o.label} (% of target)`}>{(fid) => <Input id={fid} type="number" min={0} max={1000} value={draft.payout[id] ?? ""} onChange={(e) => upd({ payout: { ...draft.payout, [id]: e.target.value } })} />}</Field>;
              })}
              <Field label="Notes" className="sm:col-span-3">{(id) => <Textarea id={id} value={draft.notes} onChange={(e) => upd({ notes: e.target.value })} />}</Field>
            </div>
          </fieldset>
          {error && <Notice tone="red">{error}</Notice>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={() => setDraft(null)}>Close</Button>
            <Button onClick={compare} loading={busy} disabled={!canCompare}>
              Preview comparison
            </Button>
            <Button variant="primary" onClick={save} loading={busy} disabled={!canCompare || !draft.name.trim()}>
              {draft.id ? "Save changes" : "Save scenario"}
            </Button>
          </div>
        </div>
      )}
      {result && (
        <div className="mt-4">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Side-by-side comparison</h3>
          <ComparisonTable comparison={result.comparison} offers={offers} />
          {result.comparison.ranking.length > 0 && (
            <p className="mt-2 text-sm text-slate-700">
              By your weights and ratings: {result.comparison.ranking.map((r) => `${r.label} (${r.score.toFixed(2)})`).join(" › ")}
            </p>
          )}
          {result.comparison.unknowns.length > 0 && (
            <div className="mt-2">
              <Notice tone="amber" title="Unknowns">
                <ul className="list-inside list-disc">
                  {result.comparison.unknowns.map((u) => (
                    <li key={u}>{u}</li>
                  ))}
                </ul>
              </Notice>
            </div>
          )}
        </div>
      )}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} danger title="Delete scenario?" confirmLabel="Delete" impact={<p>“{deleting?.name}” (weights, ratings, assumptions and rates) will be deleted. Offers are not affected.</p>} />
    </Section>
  );
}
