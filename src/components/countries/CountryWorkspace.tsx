"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, FixtureLabel, Input, LoadingState, Notice, Section, Select, Table, TagInput, TaskStatusBadge, Checkbox, formatDate, toast } from "@/components/ui";
import { FindingItem, SourceCard, type FindingView, type SourceView } from "@/components/research/SourceCard";
import { PasteSourcesForm } from "@/components/research/PasteSourcesForm";

interface Overview {
  countries: { code: string; name: string; currency: string | null; isDefault: boolean; latest: { id: string; version: number; status: string; createdAt: string; findingCount: number } | null }[];
  topics: { key: string; label: string }[];
  searchConfigured: boolean;
  aiConfigured: boolean;
}

export function CountryWorkspace() {
  const { data, error, isLoading, mutate } = useApi<Overview>("/api/countries");
  const [selected, setSelected] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  const [running, setRunning] = useState<string | null>(null);

  const research = async (country: string, body: Record<string, unknown> = { refresh: true }) => {
    setRunning(country);
    try {
      const r = await api<{ version: { status: string } }>(`/api/countries/${encodeURIComponent(country)}`, { method: "POST", body });
      toast(r.version.status === "failed" ? "Research unavailable — see details" : "Country research saved", r.version.status === "failed" ? "red" : "green");
      setSelected(country);
      await mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setRunning(null);
    }
  };

  if (isLoading && !data) return <LoadingState label="Loading countries…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  return (
    <div className="flex flex-col gap-4">
      {!data.searchConfigured && (
        <Notice tone="amber" title="Web search unavailable">
          Country research cannot retrieve live sources. Paste official sources for a country, or enter your own values in the comparison (they are labelled manual).{" "}
          <Link href="/settings?tab=providers" className="underline">
            Configure a provider
          </Link>
          .
        </Notice>
      )}
      <Section title="Target countries" description="Research uses official sources where possible, with dates. It never determines personal visa eligibility or exact tax.">
        <Table
          columns={[
            { key: "country", label: "Country" },
            { key: "status", label: "Research" },
            { key: "actions", label: "Actions" },
          ]}
          rows={data.countries.map((c) => ({
            __key: c.code,
            country: (
              <span>
                {c.name} {c.currency && <span className="text-xs text-slate-500">({c.currency})</span>} {!c.isDefault && <Badge>User-defined</Badge>}
              </span>
            ),
            status: c.latest ? (
              <span className="flex flex-wrap items-center gap-1 text-xs text-slate-600">
                <TaskStatusBadge status={c.latest.status} /> v{c.latest.version} · {formatDate(c.latest.createdAt)} · {c.latest.findingCount} findings
              </span>
            ) : (
              <span className="text-xs text-slate-500">Not researched</span>
            ),
            actions: (
              <span className="flex flex-wrap gap-1">
                <Button variant="ghost" onClick={() => setSelected(c.code)} aria-pressed={selected === c.code}>
                  View
                </Button>
                <Button loading={running === c.code} onClick={() => research(c.code)}>
                  {c.latest ? "Refresh" : "Research"}
                </Button>
              </span>
            ),
          }))}
        />
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label="Add a location (city or country)">{(id) => <Input id={id} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. Lisbon, Portugal" />}</Field>
          <Button
            disabled={!custom.trim()}
            loading={running === custom.trim()}
            onClick={async () => {
              const c = custom.trim();
              await research(c);
              setCustom("");
            }}
          >
            Add and research
          </Button>
        </div>
      </Section>

      {selected && <CountryDetail country={selected} running={running === selected} onResearch={(body) => research(selected, body)} onClose={() => setSelected(null)} />}

      <Scenarios countries={data.countries.map((c) => ({ code: c.code, name: c.name, currency: c.currency }))} />
    </div>
  );
}

interface Detail {
  country: string;
  name: string;
  versions: { id: string; version: number; status: string; createdAt: string }[];
  current: null | { id: string; version: number; status: string; findings: FindingView[]; unknowns: string[]; error: string | null; createdAt: string; isFixture: boolean };
  sources: SourceView[];
  topics: { key: string; label: string }[];
}

function CountryDetail({ country, running, onResearch, onClose }: { country: string; running: boolean; onResearch: (body: Record<string, unknown>) => void; onClose: () => void }) {
  const [versionId, setVersionId] = useState<string | null>(null);
  useEffect(() => setVersionId(null), [country]);
  const { data, error, isLoading, mutate } = useApi<Detail>(`/api/countries/${encodeURIComponent(country)}${versionId ? `?versionId=${versionId}` : ""}`);
  useEffect(() => {
    if (!running) mutate();
  }, [running]);
  if (isLoading && !data) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const cur = data.current;
  return (
    <Section
      title={`${data.name} — research`}
      description={cur ? `Version ${cur.version}, researched ${formatDate(cur.createdAt, true)}` : "Not researched yet."}
      actions={
        <>
          {data.versions.length > 1 && (
            <Select aria-label="Snapshot" value={versionId ?? data.versions[0].id} onChange={(e) => setVersionId(e.target.value === data.versions[0].id ? null : e.target.value)} options={data.versions.map((v) => ({ value: v.id, label: `v${v.version} · ${formatDate(v.createdAt)} · ${v.status}` }))} />
          )}
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      {cur && (
        <p className="mb-2 flex flex-wrap items-center gap-1 text-sm">
          <TaskStatusBadge status={cur.status} /> <FixtureLabel isFixture={cur.isFixture} />
        </p>
      )}
      {cur?.status === "failed" && <Notice tone="red" title="Research unavailable">{cur.error}</Notice>}
      {cur?.status === "partial" && cur.error && <Notice tone="amber">{cur.error}</Notice>}
      {!cur && <EmptyState title="No research for this location yet" />}
      {cur &&
        data.topics.map((t) => {
          const items = cur.findings.filter((f) => f.section === t.key);
          if (!items.length) return null;
          return (
            <div key={t.key} className="mb-3">
              <h3 className="mb-1 text-sm font-semibold text-slate-900">{t.label}</h3>
              <ul className="flex flex-col gap-2">
                {items.map((f) => (
                  <FindingItem key={f.id} finding={f} sources={data.sources} />
                ))}
              </ul>
            </div>
          );
        })}
      {cur && cur.unknowns.length > 0 && (
        <div className="mb-3">
          <h3 className="mb-1 text-sm font-semibold text-slate-900">Unknowns</h3>
          <ul className="list-disc pl-5 text-sm text-slate-700">
            {cur.unknowns.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        </div>
      )}
      {data.sources.length > 0 && (
        <details className="mb-3">
          <summary className="cursor-pointer text-sm font-semibold">Sources ({data.sources.length})</summary>
          <div className="mt-2 flex flex-col gap-1.5">
            {data.sources.map((s, i) => (
              <SourceCard key={s.id} source={s} index={i + 1} />
            ))}
          </div>
        </details>
      )}
      <details open={!cur || cur.status === "failed"}>
        <summary className="cursor-pointer text-sm font-semibold">Paste official sources</summary>
        <div className="mt-2">
          <PasteSourcesForm busy={running} onSubmit={(v) => onResearch({ refresh: false, pastedSources: v.pastedSources.map((s) => ({ url: s.url || null, title: s.title || null, text: s.text })), notes: v.manualNotes || null })} />
        </div>
      </details>
    </Section>
  );
}

// ── Scenarios ───────────────────────────────────────────────────────────

type Origin = "manual" | "sourced" | "estimate" | "unknown";
interface NumericValue {
  value: number | null;
  currency?: string | null;
  origin: Origin;
  note?: string | null;
  sourceId?: string | null;
}
interface Scenario {
  id: string;
  name: string;
  countries: string[];
  baseCurrency: string;
  inputs: Record<string, Record<string, NumericValue>>;
  priorities: string[];
  fx: Record<string, { rate: number; asOf: string; source: string; origin: "sourced" | "manual" }>;
  updatedAt: string;
}
interface ValueOut {
  native: number | null;
  currency: string | null;
  base: number | null;
  origin: Origin;
  note: string | null;
}
interface Row {
  country: string;
  label: string;
  currency: string | null;
  gross: ValueOut;
  taxRate: { value: number | null; origin: Origin; note: string | null };
  net: ValueOut;
  expenses: ValueOut;
  remainder: ValueOut;
  fx: null | { currency: string; rate: number; asOf: string; source: string; origin: string; stale: boolean };
  warnings: string[];
}
interface ScenarioView {
  scenario: Scenario;
  rows: Row[];
  fx: Record<string, null | { rate: number; asOf: string; source: string; origin: string; stale: boolean }>;
  missingRates: string[];
  research: Record<string, null | { id: string; status: string; createdAt: string }>;
}

interface FormCountry {
  currency: string;
  gross: string;
  grossOrigin: Origin;
  expenses: string;
  expensesOrigin: Origin;
  tax: string;
  visa: string;
}
interface FormState {
  id: string | null;
  name: string;
  baseCurrency: string;
  countries: string[];
  priorities: string[];
  fields: Record<string, FormCountry>;
  manualFx: Record<string, { rate: string; asOf: string }>;
}

const emptyCountry = (currency: string | null): FormCountry => ({ currency: currency ?? "", gross: "", grossOrigin: "manual", expenses: "", expensesOrigin: "manual", tax: "", visa: "" });
const num = (s: string) => (s.trim() === "" ? null : Number(s));

function toForm(s: Scenario | null, countries: { code: string; currency: string | null }[]): FormState {
  if (!s) return { id: null, name: "", baseCurrency: "USD", countries: [], priorities: [], fields: {}, manualFx: {} };
  const fields: Record<string, FormCountry> = {};
  for (const c of s.countries) {
    const f = s.inputs[c] ?? {};
    fields[c] = {
      currency: f.grossCompensation?.currency ?? f.householdExpenses?.currency ?? countries.find((x) => x.code === c)?.currency ?? "",
      gross: f.grossCompensation?.value != null ? String(f.grossCompensation.value) : "",
      grossOrigin: f.grossCompensation?.origin === "estimate" ? "estimate" : "manual",
      expenses: f.householdExpenses?.value != null ? String(f.householdExpenses.value) : "",
      expensesOrigin: f.householdExpenses?.origin === "estimate" ? "estimate" : "manual",
      tax: f.taxRatePercent?.value != null ? String(f.taxRatePercent.value) : "",
      visa: f.visaNeeds?.note ?? "",
    };
  }
  const manualFx: FormState["manualFx"] = {};
  for (const [c, r] of Object.entries(s.fx)) if (r.origin === "manual") manualFx[c] = { rate: String(r.rate), asOf: r.asOf.slice(0, 10) };
  return { id: s.id, name: s.name, baseCurrency: s.baseCurrency, countries: s.countries, priorities: s.priorities, fields, manualFx };
}

function Scenarios({ countries }: { countries: { code: string; name: string; currency: string | null }[] }) {
  const { data, error, isLoading, mutate } = useApi<{ scenarios: Scenario[] }>("/api/comparisons");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const view = useApi<ScenarioView>(activeId ? `/api/comparisons/${activeId}` : null);

  useEffect(() => {
    if (!activeId && data?.scenarios.length) setActiveId(data.scenarios[0].id);
  }, [data?.scenarios.length]);

  const currencies = useMemo(() => {
    if (!form) return [];
    return [...new Set(form.countries.map((c) => form.fields[c]?.currency?.toUpperCase()).filter((c): c is string => !!c && c !== form.baseCurrency.toUpperCase()))];
  }, [form]);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError(null);
    const inputs: Record<string, Record<string, NumericValue>> = {};
    for (const c of form.countries) {
      const f = form.fields[c] ?? emptyCountry(null);
      const cur = f.currency.trim().toUpperCase() || null;
      inputs[c] = {
        grossCompensation: { value: num(f.gross), currency: cur, origin: num(f.gross) == null ? "unknown" : f.grossOrigin },
        householdExpenses: { value: num(f.expenses), currency: cur, origin: num(f.expenses) == null ? "unknown" : f.expensesOrigin },
        taxRatePercent: { value: num(f.tax), origin: num(f.tax) == null ? "unknown" : "manual", note: num(f.tax) == null ? null : "Manual tax-rate assumption" },
        ...(f.visa.trim() ? { visaNeeds: { value: null, origin: "unknown" as Origin, note: f.visa.trim() } } : {}),
      };
    }
    const manualFx: Record<string, { rate: number; asOf: string | null }> = {};
    for (const [c, r] of Object.entries(form.manualFx)) if (r.rate.trim() && currencies.includes(c)) manualFx[c] = { rate: Number(r.rate), asOf: r.asOf || null };
    const body = { name: form.name, countries: form.countries, baseCurrency: form.baseCurrency.toUpperCase(), inputs, priorities: form.priorities, manualFx };
    try {
      if (form.id) {
        const v = await api<ScenarioView>(`/api/comparisons/${form.id}`, { method: "PUT", body });
        await view.mutate(v, { revalidate: false });
      } else {
        const r = await api<{ scenario: Scenario }>("/api/comparisons", { method: "POST", body });
        setActiveId(r.scenario.id);
      }
      await mutate();
      setForm(null);
      toast("Scenario saved");
    } catch (e) {
      setFormError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (isLoading && !data) return <LoadingState label="Loading scenarios…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  const scenarios = data?.scenarios ?? [];

  return (
    <Section
      title="Comparison scenarios"
      description="Enter compensation, expenses and an optional tax-rate assumption per country. Net income is only estimated from your manual tax assumption; currencies use dated reference rates or your manual rate."
      actions={
        <>
          {scenarios.length > 0 && <Select aria-label="Scenario" value={activeId ?? ""} onChange={(e) => setActiveId(e.target.value)} options={scenarios.map((s) => ({ value: s.id, label: s.name }))} />}
          <Button variant="primary" onClick={() => setForm(toForm(null, countries))}>
            New scenario
          </Button>
        </>
      }
    >
      {form ? (
        <ScenarioForm form={form} setForm={setForm} countries={countries} currencies={currencies} saving={saving} error={formError} onSave={save} onCancel={() => setForm(null)} />
      ) : !activeId ? (
        <EmptyState title="No scenarios yet" description="Create a scenario to compare at least two countries side by side." />
      ) : view.error ? (
        <ErrorState error={view.error} onRetry={() => view.mutate()} />
      ) : !view.data ? (
        <LoadingState />
      ) : (
        <>
          <ComparisonTable v={view.data} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button onClick={() => setForm(toForm(view.data!.scenario, countries))}>Edit scenario</Button>
            <Button onClick={async () => view.mutate(await api<ScenarioView>(`/api/comparisons/${activeId}?refreshFx=1`), { revalidate: false })}>Refresh exchange rates</Button>
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete scenario
            </Button>
          </div>
          <ConfirmDialog
            open={confirmDelete}
            onClose={() => setConfirmDelete(false)}
            danger
            title="Delete scenario?"
            impact="This permanently deletes the scenario and its manual values. Country research is not affected."
            confirmLabel="Delete"
            onConfirm={async () => {
              try {
                await api(`/api/comparisons/${activeId}`, { method: "DELETE" });
                setConfirmDelete(false);
                setActiveId(null);
                await mutate();
              } catch (e) {
                toast(errorMessage(e), "red");
              }
            }}
          />
        </>
      )}
    </Section>
  );
}

function ScenarioForm({ form, setForm, countries, currencies, saving, error, onSave, onCancel }: { form: FormState; setForm: (f: FormState) => void; countries: { code: string; name: string; currency: string | null }[]; currencies: string[]; saving: boolean; error: string | null; onSave: () => void; onCancel: () => void }) {
  const toggle = (code: string, on: boolean) => {
    const cs = on ? [...form.countries, code] : form.countries.filter((c) => c !== code);
    const fields = { ...form.fields };
    if (on && !fields[code]) fields[code] = emptyCountry(countries.find((c) => c.code === code)?.currency ?? null);
    setForm({ ...form, countries: cs, fields });
  };
  const setField = (code: string, patch: Partial<FormCountry>) => setForm({ ...form, fields: { ...form.fields, [code]: { ...(form.fields[code] ?? emptyCountry(null)), ...patch } } });
  const originOptions = [
    { value: "manual", label: "Manual (my value)" },
    { value: "estimate", label: "Estimate (my estimate)" },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
        <Field label="Scenario name" required>
          {(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}
        </Field>
        <Field label="Base currency" hint="3-letter code, e.g. EUR">
          {(id) => <Input id={id} value={form.baseCurrency} maxLength={3} onChange={(e) => setForm({ ...form, baseCurrency: e.target.value.toUpperCase() })} />}
        </Field>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Countries (choose at least two)</legend>
        <div className="mt-1 flex flex-wrap gap-3">
          {countries.map((c) => (
            <Checkbox key={c.code} label={c.name} checked={form.countries.includes(c.code)} onChange={(v) => toggle(c.code, v)} />
          ))}
        </div>
      </fieldset>
      <Field label="Personal priorities" hint="Comma-separated, e.g. air quality, visa stability, schools">
        {(id) => <TagInput id={id} value={form.priorities} onChange={(v) => setForm({ ...form, priorities: v })} />}
      </Field>
      {form.countries.map((code) => {
        const f = form.fields[code] ?? emptyCountry(null);
        return (
          <fieldset key={code} className="rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">{countries.find((c) => c.code === code)?.name ?? code}</legend>
            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="Currency">{(id) => <Input id={id} value={f.currency} maxLength={3} onChange={(e) => setField(code, { currency: e.target.value.toUpperCase() })} />}</Field>
              <Field label="Gross compensation (annual)">{(id) => <Input id={id} type="number" min={0} value={f.gross} onChange={(e) => setField(code, { gross: e.target.value })} />}</Field>
              <Field label="Gross value type">{(id) => <Select id={id} value={f.grossOrigin} onChange={(e) => setField(code, { grossOrigin: e.target.value as Origin })} options={originOptions} />}</Field>
              <Field label="Tax-rate assumption (%)" hint="Optional, manual. Not tax advice.">
                {(id) => <Input id={id} type="number" min={0} max={100} step={0.1} value={f.tax} onChange={(e) => setField(code, { tax: e.target.value })} />}
              </Field>
              <Field label="Household expenses (annual)">{(id) => <Input id={id} type="number" min={0} value={f.expenses} onChange={(e) => setField(code, { expenses: e.target.value })} />}</Field>
              <Field label="Expenses value type">{(id) => <Select id={id} value={f.expensesOrigin} onChange={(e) => setField(code, { expensesOrigin: e.target.value as Origin })} options={originOptions} />}</Field>
              <Field label="Visa needs (your note)" className="sm:col-span-2">
                {(id) => <Input id={id} value={f.visa} onChange={(e) => setField(code, { visa: e.target.value })} placeholder="e.g. would need employer sponsorship" />}
              </Field>
            </div>
          </fieldset>
        );
      })}
      {currencies.length > 0 && (
        <fieldset className="rounded-md border border-slate-200 p-3">
          <legend className="px-1 text-sm font-medium">Manual exchange rates (optional)</legend>
          <p className="mb-2 text-xs text-slate-500">Leave empty to use dated reference rates (ECB via Frankfurter) when available. Manual rates are labelled “manual”.</p>
          {currencies.map((c) => (
            <div key={c} className="grid gap-2 sm:grid-cols-2">
              <Field label={`1 ${c} = ? ${form.baseCurrency}`}>{(id) => <Input id={id} type="number" min={0} step="any" value={form.manualFx[c]?.rate ?? ""} onChange={(e) => setForm({ ...form, manualFx: { ...form.manualFx, [c]: { rate: e.target.value, asOf: form.manualFx[c]?.asOf ?? "" } } })} />}</Field>
              <Field label="Rate date">{(id) => <Input id={id} type="date" value={form.manualFx[c]?.asOf ?? ""} onChange={(e) => setForm({ ...form, manualFx: { ...form.manualFx, [c]: { rate: form.manualFx[c]?.rate ?? "", asOf: e.target.value } } })} />}</Field>
            </div>
          ))}
        </fieldset>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button variant="primary" loading={saving} disabled={!form.name.trim() || form.countries.length < 2} onClick={onSave}>
          Save scenario
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}

const ORIGIN_BADGE: Record<string, { tone: "blue" | "violet" | "green" | "neutral"; label: string }> = {
  manual: { tone: "blue", label: "Manual" },
  estimate: { tone: "violet", label: "Estimate" },
  sourced: { tone: "green", label: "Sourced" },
  unknown: { tone: "neutral", label: "Unknown" },
};

function fmt(n: number | null, cur: string | null) {
  if (n == null) return null;
  return `${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}${cur ? ` ${cur}` : ""}`;
}

function Cell({ v, base }: { v: ValueOut; base: string }) {
  const b = ORIGIN_BADGE[v.origin];
  return (
    <div>
      <div className="font-medium text-slate-900">{fmt(v.base, base) ?? <span className="text-slate-500">Unknown</span>}</div>
      {v.native != null && v.currency && v.currency !== base && <div className="text-xs text-slate-500">{fmt(v.native, v.currency)}</div>}
      <Badge tone={b.tone}>{b.label}</Badge>
      {v.note && <div className="mt-0.5 text-xs text-slate-500">{v.note}</div>}
    </div>
  );
}

function ComparisonTable({ v }: { v: ScenarioView }) {
  const base = v.scenario.baseCurrency;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-slate-600">
        All amounts annual, converted to {base}. Updated {formatDate(v.scenario.updatedAt, true)}.{v.scenario.priorities.length > 0 && ` Priorities: ${v.scenario.priorities.join(", ")}.`}
      </p>
      {v.missingRates.length > 0 && <Notice tone="amber">No exchange rate available for {v.missingRates.join(", ")} → {base}. Edit the scenario to enter a manual rate; values are not converted until then.</Notice>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Side-by-side country comparison</caption>
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th scope="col" className="px-2 py-2">
                Measure
              </th>
              {v.rows.map((r) => (
                <th key={r.country} scope="col" className="px-2 py-2">
                  {r.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 align-top">
            {(
              [
                ["Gross compensation", (r: Row) => <Cell v={r.gross} base={base} />],
                [
                  "Tax-rate assumption",
                  (r: Row) => (
                    <div>
                      <div>{r.taxRate.value != null ? `${r.taxRate.value}%` : <span className="text-slate-500">Unknown</span>}</div>
                      <Badge tone={ORIGIN_BADGE[r.taxRate.origin].tone}>{ORIGIN_BADGE[r.taxRate.origin].label}</Badge>
                      {r.taxRate.note && <div className="text-xs text-slate-500">{r.taxRate.note}</div>}
                    </div>
                  ),
                ],
                ["Estimated net", (r: Row) => <Cell v={r.net} base={base} />],
                ["Household expenses", (r: Row) => <Cell v={r.expenses} base={base} />],
                ["Remainder", (r: Row) => <Cell v={r.remainder} base={base} />],
                [
                  "Exchange rate",
                  (r: Row) =>
                    r.fx ? (
                      <div className="text-xs">
                        1 {r.fx.currency} = {r.fx.rate} {base}
                        <div className="text-slate-500">
                          {r.fx.source} · as of {r.fx.asOf.slice(0, 10)}
                        </div>
                        {r.fx.origin === "manual" ? <Badge tone="blue">Manual rate</Badge> : r.fx.stale ? <Badge tone="amber">Stale rate (&gt;7 days)</Badge> : <Badge tone="green">Sourced</Badge>}
                      </div>
                    ) : r.currency === base ? (
                      <span className="text-xs text-slate-500">Base currency</span>
                    ) : (
                      <span className="text-xs text-amber-800">No rate</span>
                    ),
                ],
                [
                  "Visa needs (your note)",
                  (r: Row) => <span className="text-xs text-slate-700">{v.scenario.inputs[r.country]?.visaNeeds?.note ?? "—"}</span>,
                ],
                [
                  "Country research",
                  (r: Row) => {
                    const res = v.research[r.country];
                    return res ? (
                      <span className="text-xs">
                        <TaskStatusBadge status={res.status} /> {formatDate(res.createdAt)}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">Not researched</span>
                    );
                  },
                ],
              ] as [string, (r: Row) => ReactNode][]
            ).map(([label, render]) => (
              <tr key={label}>
                <th scope="row" className="px-2 py-2 text-xs font-medium text-slate-600">
                  {label}
                </th>
                {v.rows.map((r) => (
                  <td key={r.country} className="px-2 py-2">
                    {render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {v.rows.some((r) => r.warnings.length) && (
        <ul className="list-disc pl-5 text-xs text-amber-800">
          {v.rows.flatMap((r) => r.warnings.map((w, i) => <li key={`${r.country}-${i}`}>{`${r.label}: ${w}`}</li>))}
        </ul>
      )}
      <p className="text-xs text-slate-500">This comparison does not determine visa eligibility or exact taxes. Verify with official sources or a qualified adviser.</p>
    </div>
  );
}
