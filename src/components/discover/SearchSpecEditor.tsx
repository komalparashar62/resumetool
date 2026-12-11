"use client";
import { useMemo, useState } from "react";
import { Check, ChevronDown, Globe, MapPin, Plus, Search, X } from "lucide-react";
import { Avatar, Button, Field, Input, Select, TagInput, cx } from "@/components/ui";
import { useApi } from "@/lib/client/api";
import { COMPANY_CATALOG, boardName } from "@/lib/discover/catalog";
import type { BoardToken, SearchSpec } from "./types";

export const SOURCE_OPTIONS: { id: string; label: string; hint: string }[] = [
  { id: "adzuna", label: "Adzuna job API", hint: "Needs an Adzuna App ID/key (Settings → Integrations) and a country." },
  { id: "greenhouse", label: "Greenhouse boards", hint: "Public employer boards — add company board tokens." },
  { id: "lever", label: "Lever boards", hint: "Public employer boards — add company board tokens." },
  { id: "ashby", label: "Ashby boards", hint: "Public employer boards — add company board tokens." },
  { id: "web_search", label: "Web search", hint: "Snippets only — never confirmed vacancies. Uses your search provider." },
];

export const COUNTRY_OPTIONS = [
  { value: "", label: "Any country" },
  ...[
    ["in", "India"],
    ["gb", "United Kingdom"],
    ["us", "United States"],
    ["ca", "Canada"],
    ["de", "Germany"],
    ["au", "Australia"],
    ["nl", "Netherlands"],
    ["sg", "Singapore"],
    ["ae", "United Arab Emirates (not on Adzuna)"],
    ["fr", "France"],
    ["at", "Austria"],
    ["be", "Belgium"],
    ["br", "Brazil"],
    ["ch", "Switzerland"],
    ["es", "Spain"],
    ["it", "Italy"],
    ["mx", "Mexico"],
    ["nz", "New Zealand"],
    ["pl", "Poland"],
    ["za", "South Africa"],
  ].map(([value, label]) => ({ value, label })),
];

const SENIORITY = ["intern", "junior", "mid", "senior", "lead", "principal", "director", "executive"];
const BOARD_KINDS = ["greenhouse", "lever", "ashby"] as const;

const INDIA = COMPANY_CATALOG.find((g) => g.id === "india")!;
export const EMPTY_SPEC: SearchSpec = {
  query: "",
  sources: ["greenhouse", "lever", "ashby"],
  boardTokens: INDIA.companies.map((c) => ({ provider: c.provider, token: c.token })),
  filters: { sponsorship: "any" },
};

const key = (t: BoardToken) => `${t.provider}:${t.token}`;

/** Board sources follow the chosen companies; Adzuna and web search are toggled on their own. */
function withTokens(spec: SearchSpec, boardTokens: BoardToken[]): SearchSpec {
  const extra = spec.sources.filter((s) => !(BOARD_KINDS as readonly string[]).includes(s));
  const boards = BOARD_KINDS.filter((k) => boardTokens.some((t) => t.provider === k));
  return { ...spec, boardTokens, sources: [...boards, ...extra] };
}

/** A small on/off pill. aria-pressed carries the state; the tick shows it visually. */
function Pill({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={cx(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] transition-colors",
        on ? "border-emerald-300 bg-emerald-50 font-medium text-emerald-900" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900",
      )}
    >
      {on && <Check size={12} strokeWidth={3} aria-hidden className="text-emerald-600" />}
      {children}
    </button>
  );
}

export function SearchSpecEditor({ value, onChange, submit, suggestions = [] }: { value: SearchSpec; onChange: (v: SearchSpec) => void; submit?: React.ReactNode; suggestions?: string[] }) {
  const f = value.filters;
  const setF = (patch: Partial<SearchSpec["filters"]>) => onChange({ ...value, filters: { ...f, ...patch } });
  const toggle = <T extends string>(arr: T[] | undefined, v: T) => ((arr ?? []).includes(v) ? (arr ?? []).filter((x) => x !== v) : [...(arr ?? []), v]);
  const [group, setGroup] = useState(COMPANY_CATALOG[0].id);
  const [customOpen, setCustomOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tokenProvider, setTokenProvider] = useState<BoardToken["provider"]>("greenhouse");
  const [tokenText, setTokenText] = useState("");
  const integrations = useApi<{ adzuna: { configured: boolean } }>("/api/integrations");
  const adzunaReady = integrations.data?.adzuna.configured ?? false;

  const selected = useMemo(() => new Set(value.boardTokens.map(key)), [value.boardTokens]);
  const current = COMPANY_CATALOG.find((g) => g.id === group)!;
  const catalogKeys = useMemo(() => new Set(COMPANY_CATALOG.flatMap((g) => g.companies.map((c) => `${c.provider}:${c.token}`))), []);
  const custom = value.boardTokens.filter((t) => !catalogKeys.has(key(t)));
  const allInGroup = current.companies.every((c) => selected.has(key(c)));
  const filterCount = [f.titles?.length, f.domain, f.postedWithinDays, f.salaryMin, f.seniority?.length, f.sponsorship && f.sponsorship !== "any"].filter(Boolean).length;

  const toggleCompany = (t: BoardToken) => onChange(withTokens(value, selected.has(key(t)) ? value.boardTokens.filter((x) => key(x) !== key(t)) : [...value.boardTokens, { provider: t.provider, token: t.token }]));
  const setGroupAll = (on: boolean) => {
    const groupKeys = new Set(current.companies.map((c) => `${c.provider}:${c.token}`));
    const rest = value.boardTokens.filter((t) => !groupKeys.has(key(t)));
    onChange(withTokens(value, on ? [...rest, ...current.companies.map((c) => ({ provider: c.provider, token: c.token }))] : rest));
  };
  const addToken = () => {
    const token = tokenText.trim().toLowerCase();
    if (!token || selected.has(`${tokenProvider}:${token}`)) return;
    onChange(withTokens(value, [...value.boardTokens, { provider: tokenProvider, token }]));
    setTokenText("");
  };
  const toggleSource = (s: string) => onChange({ ...value, sources: toggle(value.sources, s) });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="flex flex-col gap-2 md:flex-row">
          <div className="relative flex-1">
            <Search size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input aria-label="Role or keywords" value={value.query} onChange={(e) => onChange({ ...value, query: e.target.value })} placeholder="Role or keywords, e.g. product manager" className="h-10 pl-9 text-[14px]" />
          </div>
          <div className="relative md:w-52">
            <MapPin size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input aria-label="City" value={f.city ?? ""} onChange={(e) => setF({ city: e.target.value || null })} placeholder="City, e.g. Bengaluru" className="h-10 pl-9 text-[14px]" />
          </div>
          <div className="relative md:w-48">
            <Globe size={16} aria-hidden className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-slate-400" />
            <Select aria-label="Country" value={f.country ?? ""} onChange={(e) => setF({ country: e.target.value || null })} options={COUNTRY_OPTIONS} className="h-10 pl-9 text-[14px]" />
          </div>
          {submit}
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12.5px]">
          {suggestions.length > 0 && <span className="mr-0.5 text-slate-500">From your profile:</span>}
          {suggestions.map((s) => (
            <button key={s} type="button" onClick={() => onChange({ ...value, query: s })} className="inline-flex h-7 items-center rounded-full bg-orange-50 px-2.5 text-orange-800 ring-1 ring-inset ring-orange-200 hover:bg-orange-100">
              {s}
            </button>
          ))}
          {suggestions.length > 0 && <span aria-hidden className="mx-1 h-4 w-px bg-slate-200" />}
          {(["remote", "hybrid", "onsite"] as const).map((m) => (
            <Pill key={m} on={(f.workModels ?? []).includes(m)} onClick={() => setF({ workModels: toggle(f.workModels, m) })}>
              {m === "onsite" ? "On-site" : m[0].toUpperCase() + m.slice(1)}
            </Pill>
          ))}
          <span aria-hidden className="mx-1 h-4 w-px bg-slate-200" />
          {[
            { d: 7, l: "Past week" },
            { d: 30, l: "Past month" },
          ].map((p) => (
            <Pill key={p.d} on={f.postedWithinDays === p.d} onClick={() => setF({ postedWithinDays: f.postedWithinDays === p.d ? null : p.d })}>
              {p.l}
            </Pill>
          ))}
        </div>
      </div>

      <fieldset>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <legend className="text-[13px] font-medium text-slate-900">
            Companies to search <span className="tabular ml-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[11.5px] font-medium text-emerald-800">{value.boardTokens.length} selected</span>
          </legend>
          <div className="flex items-center gap-1">
            <Button variant="ghost" onClick={() => setGroupAll(!allInGroup)}>
              {allInGroup ? "Clear this group" : "Select this group"}
            </Button>
            {value.boardTokens.length > 0 && (
              <Button variant="ghost" onClick={() => onChange(withTokens(value, []))}>
                Clear all
              </Button>
            )}
          </div>
        </div>
        <div role="tablist" aria-label="Company groups" className="mb-3 flex flex-wrap gap-1">
          {COMPANY_CATALOG.map((g) => {
            const n = g.companies.filter((c) => selected.has(key(c))).length;
            return (
              <button
                key={g.id}
                role="tab"
                type="button"
                aria-selected={group === g.id}
                onClick={() => setGroup(g.id)}
                className={cx("inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px]", group === g.id ? "bg-slate-900 font-medium text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")}
              >
                {g.label}
                {n > 0 && <span className={cx("tabular rounded px-1 text-[11px]", group === g.id ? "bg-white/20" : "bg-emerald-100 text-emerald-800")}>{n}</span>}
              </button>
            );
          })}
        </div>
        <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4" role="tabpanel" aria-label={current.label}>
          {current.companies.map((c) => {
            const on = selected.has(key(c));
            return (
              <li key={key(c)}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleCompany(c)}
                  className={cx("flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left text-[13px] transition-colors", on ? "border-emerald-300 bg-emerald-50/70 text-slate-900" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300")}
                >
                  <Avatar name={c.name} size={22} />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span aria-hidden className={cx("grid h-4 w-4 shrink-0 place-items-center rounded border", on ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300")}>
                    {on && <Check size={11} strokeWidth={3} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {custom.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Companies you added">
            {custom.map((t) => (
              <li key={key(t)} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-emerald-50 pl-1 pr-2 text-[12.5px] text-emerald-900 ring-1 ring-inset ring-emerald-200">
                <Avatar name={boardName(t)} size={20} className="rounded-full" />
                {boardName(t)}
                <span className="text-emerald-700/70">{t.provider}</span>
                <button type="button" aria-label={`Remove ${boardName(t)}`} className="rounded text-emerald-700 hover:text-emerald-950" onClick={() => toggleCompany(t)}>
                  <X size={13} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" onClick={() => setCustomOpen((v) => !v)} aria-expanded={customOpen} className="mt-2 inline-flex items-center gap-1 text-[12.5px] text-slate-500 hover:text-slate-900">
          <Plus size={13} aria-hidden />
          Add a company that is not listed
        </button>
        {customOpen && (
          <div className="mt-2 rounded-lg bg-slate-50 p-3">
            <p className="mb-2 text-[12.5px] text-slate-600">
              Use the company code from its job board address: boards.greenhouse.io/<b>acme</b>, jobs.lever.co/<b>acme</b> or jobs.ashbyhq.com/<b>acme</b>.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Job board">
                {(id) => (
                  <Select
                    id={id}
                    value={tokenProvider}
                    onChange={(e) => setTokenProvider(e.target.value as BoardToken["provider"])}
                    options={[
                      { value: "greenhouse", label: "Greenhouse" },
                      { value: "lever", label: "Lever" },
                      { value: "ashby", label: "Ashby" },
                    ]}
                  />
                )}
              </Field>
              <Field label="Company code">
                {(id) => (
                  <Input
                    id={id}
                    value={tokenText}
                    onChange={(e) => setTokenText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addToken();
                      }
                    }}
                    placeholder="acme"
                  />
                )}
              </Field>
              <Button onClick={addToken} disabled={!tokenText.trim()}>
                Add company
              </Button>
            </div>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-[13px] font-medium text-slate-900">Also search</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={cx("flex cursor-pointer items-start gap-3 rounded-lg border p-3", value.sources.includes("adzuna") ? "border-sky-300 bg-sky-50/60" : "border-slate-200")}>
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-sky-600" checked={value.sources.includes("adzuna")} onChange={() => toggleSource("adzuna")} />
            <span className="min-w-0 text-[13px]">
              <span className="font-medium text-slate-900">Adzuna</span>
              <span className="ml-2 text-[11.5px] font-medium">{adzunaReady ? <span className="text-emerald-700">Connected</span> : <span className="text-amber-700">Needs a free key</span>}</span>
              <span className="block text-[12.5px] text-slate-500">
                Thousands of listings from many employers, by country.{" "}
                {!adzunaReady && (
                  <a className="text-indigo-700 hover:underline" href="/settings?tab=integrations">
                    Connect in Settings
                  </a>
                )}
              </span>
            </span>
          </label>
          <label className={cx("flex cursor-pointer items-start gap-3 rounded-lg border p-3", value.sources.includes("web_search") ? "border-violet-300 bg-violet-50/60" : "border-slate-200")}>
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-violet-600" checked={value.sources.includes("web_search")} onChange={() => toggleSource("web_search")} />
            <span className="min-w-0 text-[13px]">
              <span className="font-medium text-slate-900">Web search</span>
              <span className="block text-[12.5px] text-slate-500">Search snippets only, never confirmed vacancies. Uses your search provider.</span>
            </span>
          </label>
        </div>
      </fieldset>

      <div>
        <button type="button" onClick={() => setFiltersOpen((v) => !v)} aria-expanded={filtersOpen} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-700 hover:text-slate-900">
          <ChevronDown size={15} aria-hidden className={cx("transition-transform", filtersOpen && "rotate-180")} />
          More filters
          {filterCount > 0 && <span className="tabular rounded bg-indigo-600 px-1.5 text-[11px] text-white">{filterCount}</span>}
        </button>
        {filtersOpen && (
          <div className="mt-3 rounded-lg border border-slate-200 p-4">
            <p className="mb-3 text-[12.5px] text-slate-500">Filters drop only results whose stated details conflict. Results with unknown details stay, labelled as unknown.</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Title must include (any)">{(id) => <TagInput id={id} value={f.titles ?? []} onChange={(v) => setF({ titles: v })} placeholder="engineer, developer" />}</Field>
              <Field label="Domain or industry keyword">{(id) => <Input id={id} value={f.domain ?? ""} onChange={(e) => setF({ domain: e.target.value || null })} placeholder="fintech" />}</Field>
              <Field label="Posted within (days)">
                {(id) => <Input id={id} type="number" min={1} max={365} value={f.postedWithinDays ?? ""} onChange={(e) => setF({ postedWithinDays: e.target.value ? Number(e.target.value) : null })} />}
              </Field>
              <div className="grid grid-cols-[1fr_6rem] gap-2">
                <Field label="Minimum salary">{(id) => <Input id={id} type="number" min={0} value={f.salaryMin ?? ""} onChange={(e) => setF({ salaryMin: e.target.value ? Number(e.target.value) : null })} />}</Field>
                <Field label="Currency">{(id) => <Input id={id} maxLength={3} value={f.salaryCurrency ?? ""} onChange={(e) => setF({ salaryCurrency: e.target.value.toUpperCase() || null })} placeholder="INR" />}</Field>
              </div>
              <Field label="Visa sponsorship" hint="“Not stated” is not the same as “no”.">
                {(id) => (
                  <Select
                    id={id}
                    value={f.sponsorship ?? "any"}
                    onChange={(e) => setF({ sponsorship: e.target.value as SearchSpec["filters"]["sponsorship"] })}
                    options={[
                      { value: "any", label: "Any" },
                      { value: "yes", label: "Stated: sponsorship available" },
                      { value: "yes_or_unknown", label: "Available or not stated" },
                      { value: "unknown", label: "Not stated (unknown)" },
                      { value: "no", label: "Stated: no sponsorship" },
                    ]}
                  />
                )}
              </Field>
              <fieldset className="sm:col-span-2 lg:col-span-3">
                <legend className="mb-1.5 text-[13px] font-medium text-slate-700">Seniority (read from the title)</legend>
                <div className="flex flex-wrap gap-1.5">
                  {SENIORITY.map((m) => (
                    <Pill key={m} on={(f.seniority ?? []).includes(m)} onClick={() => setF({ seniority: toggle(f.seniority, m) })}>
                      {m[0].toUpperCase() + m.slice(1)}
                    </Pill>
                  ))}
                </div>
              </fieldset>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
