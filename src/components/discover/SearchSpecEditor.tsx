"use client";
import { useState } from "react";
import { Button, Checkbox, Field, Input, Select, TagInput, Badge } from "@/components/ui";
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
    ["gb", "United Kingdom"],
    ["us", "United States"],
    ["ca", "Canada"],
    ["de", "Germany"],
    ["au", "Australia"],
    ["nl", "Netherlands"],
    ["sg", "Singapore"],
    ["in", "India"],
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
  ].map(([value, label]) => ({ value, label: `${label} (${value})` })),
];

const SENIORITY = ["intern", "junior", "mid", "senior", "lead", "principal", "director", "executive"];

export const EMPTY_SPEC: SearchSpec = { query: "", sources: ["greenhouse", "lever", "ashby"], boardTokens: [], filters: { sponsorship: "any" } };

export function SearchSpecEditor({ value, onChange }: { value: SearchSpec; onChange: (v: SearchSpec) => void }) {
  const f = value.filters;
  const setF = (patch: Partial<SearchSpec["filters"]>) => onChange({ ...value, filters: { ...f, ...patch } });
  const toggle = <T extends string>(arr: T[] | undefined, v: T) => ((arr ?? []).includes(v) ? (arr ?? []).filter((x) => x !== v) : [...(arr ?? []), v]);
  const [tokenProvider, setTokenProvider] = useState<BoardToken["provider"]>("greenhouse");
  const [tokenText, setTokenText] = useState("");
  const usesBoards = value.sources.some((s) => s === "greenhouse" || s === "lever" || s === "ashby");

  const addToken = () => {
    const token = tokenText.trim();
    if (!token) return;
    if (value.boardTokens.some((t) => t.provider === tokenProvider && t.token === token)) return;
    onChange({ ...value, boardTokens: [...value.boardTokens, { provider: tokenProvider, token }], sources: value.sources.includes(tokenProvider) ? value.sources : [...value.sources, tokenProvider] });
    setTokenText("");
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label="Search query" hint="Role keywords, e.g. “data engineer”. Board listings are matched on title/department.">
        {(id) => <Input id={id} value={value.query} onChange={(e) => onChange({ ...value, query: e.target.value })} placeholder="e.g. backend engineer" />}
      </Field>

      <fieldset>
        <legend className="mb-1 text-sm font-medium text-slate-700">Sources</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {SOURCE_OPTIONS.map((s) => (
            <div key={s.id}>
              <Checkbox label={s.label} checked={value.sources.includes(s.id)} onChange={() => onChange({ ...value, sources: toggle(value.sources, s.id) })} />
              <p className="ml-6 text-xs text-slate-500">{s.hint}</p>
            </div>
          ))}
        </div>
      </fieldset>

      {usesBoards && (
        <fieldset className="rounded-md border border-slate-200 p-3">
          <legend className="px-1 text-sm font-medium text-slate-700">Company board tokens</legend>
          <p className="mb-2 text-xs text-slate-500">
            The token is the company slug in its public board URL, e.g. boards.greenhouse.io/<b>acme</b>, jobs.lever.co/<b>acme</b>, jobs.ashbyhq.com/<b>acme</b>.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Board">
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
            <Field label="Token">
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
            <Button onClick={addToken}>Add token</Button>
          </div>
          {value.boardTokens.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Board tokens">
              {value.boardTokens.map((t) => (
                <li key={`${t.provider}:${t.token}`}>
                  <Badge tone="blue">
                    {t.provider}: {t.token}
                    <button type="button" aria-label={`Remove ${t.provider} token ${t.token}`} className="ml-1" onClick={() => onChange({ ...value, boardTokens: value.boardTokens.filter((x) => x !== t) })}>
                      ✕
                    </button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}

      <fieldset className="rounded-md border border-slate-200 p-3">
        <legend className="px-1 text-sm font-medium text-slate-700">Filters</legend>
        <p className="mb-2 text-xs text-slate-500">Filters remove only results whose known details conflict. Results with unknown details are kept and labelled “unknown”.</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Title must include (any)">{(id) => <TagInput id={id} value={f.titles ?? []} onChange={(v) => setF({ titles: v })} placeholder="engineer, developer" />}</Field>
          <Field label="Domain / industry keyword">{(id) => <Input id={id} value={f.domain ?? ""} onChange={(e) => setF({ domain: e.target.value || null })} placeholder="fintech" />}</Field>
          <Field label="Country">{(id) => <Select id={id} value={f.country ?? ""} onChange={(e) => setF({ country: e.target.value || null })} options={COUNTRY_OPTIONS} />}</Field>
          <Field label="City">{(id) => <Input id={id} value={f.city ?? ""} onChange={(e) => setF({ city: e.target.value || null })} placeholder="London" />}</Field>
          <Field label="Posted within (days)">
            {(id) => <Input id={id} type="number" min={1} max={365} value={f.postedWithinDays ?? ""} onChange={(e) => setF({ postedWithinDays: e.target.value ? Number(e.target.value) : null })} />}
          </Field>
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <Field label="Minimum salary">{(id) => <Input id={id} type="number" min={0} value={f.salaryMin ?? ""} onChange={(e) => setF({ salaryMin: e.target.value ? Number(e.target.value) : null })} />}</Field>
            <Field label="Currency">{(id) => <Input id={id} maxLength={3} value={f.salaryCurrency ?? ""} onChange={(e) => setF({ salaryCurrency: e.target.value.toUpperCase() || null })} placeholder="GBP" />}</Field>
          </div>
          <Field label="Visa sponsorship" hint="“Unknown” means the posting does not say — it is not the same as “no”.">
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
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">Work model</legend>
            <div className="mt-1 flex flex-wrap gap-3">
              {(["remote", "hybrid", "onsite"] as const).map((m) => (
                <Checkbox key={m} label={m} checked={(f.workModels ?? []).includes(m)} onChange={() => setF({ workModels: toggle(f.workModels, m) })} />
              ))}
            </div>
          </fieldset>
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium text-slate-700">Seniority (from title)</legend>
            <div className="mt-1 flex flex-wrap gap-3">
              {SENIORITY.map((m) => (
                <Checkbox key={m} label={m} checked={(f.seniority ?? []).includes(m)} onChange={() => setF({ seniority: toggle(f.seniority, m) })} />
              ))}
            </div>
          </fieldset>
        </div>
      </fieldset>
    </div>
  );
}
