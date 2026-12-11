"use client";
import { useEffect, useMemo, useState } from "react";
import { api, ApiError, errorMessage, useApi } from "@/lib/client/api";
import { Button, Checkbox, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Section, Select, TabPanel, Tabs, Textarea, toast } from "@/components/ui";
import { SearchSpecEditor, EMPTY_SPEC } from "./SearchSpecEditor";
import { ResultsList } from "./ResultsList";
import { SavedSearches, SaveSearchDialog } from "./SavedSearches";
import type { DiscoveredJob, SearchSpec, SourceError } from "./types";

interface RunResponse {
  results: DiscoveredJob[];
  fetched: number;
  matched: number;
  inserted: number;
  refreshed: number;
  duplicates: number;
  errors: SourceError[];
}

function RunSummary({ r, companies }: { r: RunResponse; companies: number }) {
  const [showErrors, setShowErrors] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1" role="status">
        <p className="text-[15px] font-semibold text-slate-900">
          <span className="tabular">{r.results.length}</span> matching job{r.results.length === 1 ? "" : "s"}
        </p>
        <p className="tabular text-[12.5px] text-slate-500">
          {companies ? `from ${companies} compan${companies === 1 ? "y" : "ies"}` : ""}{r.fetched > r.matched ? `, ${r.fetched - r.matched} removed by your filters` : ""}
        </p>
        <span className="tabular rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">{r.inserted} new</span>
        {r.refreshed > 0 && <span className="tabular rounded-full bg-slate-100 px-2 py-0.5 text-[12px] text-slate-600">{r.refreshed} seen before</span>}
        {r.duplicates > 0 && <span className="tabular rounded-full bg-slate-100 px-2 py-0.5 text-[12px] text-slate-600">{r.duplicates} duplicates skipped</span>}
      </div>
      {r.errors.length > 0 && (
        <Notice tone="amber" title={`${r.errors.length} source${r.errors.length === 1 ? "" : "s"} could not be read${r.inserted || r.refreshed ? ", so results are partial" : ""}`}>
          <button type="button" className="underline" onClick={() => setShowErrors((v) => !v)} aria-expanded={showErrors}>
            {showErrors ? "Hide details" : "Show details"}
          </button>
          {showErrors && (
            <ul className="mt-1 list-disc pl-5">
              {r.errors.map((e, i) => (
                <li key={i}>
                  <b>{e.source}</b>: {e.message}
                </li>
              ))}
            </ul>
          )}
        </Notice>
      )}
    </div>
  );
}

const SPEC_KEY = "careeros.discover.lastSearch";

/** Titles containing the exact phrase you searched come first, then the most recently posted. */
function rankResults(jobs: DiscoveredJob[], query: string): DiscoveredJob[] {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, " ");
  const exact = (j: DiscoveredJob) => (phrase && j.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").includes(phrase.replace(/[^a-z0-9]+/g, " ").trim()) ? 1 : 0);
  return [...jobs].sort((a, b) => exact(b) - exact(a) || (b.postedAt ?? "").localeCompare(a.postedAt ?? ""));
}

function SearchTab({ onDone }: { onDone: () => void }) {
  const [spec, setSpec] = useState<SearchSpec>(EMPTY_SPEC);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const prefs = useApi<{ preferences: { targetRoles: string[] } }>("/api/preferences");
  const roles = prefs.data?.preferences.targetRoles ?? [];

  // Come back to the last search you ran on this device.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(SPEC_KEY);
      if (saved) setSpec({ ...EMPTY_SPEC, ...(JSON.parse(saved) as SearchSpec) });
    } catch {
      /* ignore a damaged saved search */
    }
  }, []);
  useEffect(() => {
    if (!spec.query && roles[0]) setSpec((s) => (s.query ? s : { ...s, query: roles[0] }));
  }, [roles.join("|")]);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      localStorage.setItem(SPEC_KEY, JSON.stringify(spec));
    } catch {
      /* storage full or blocked: searching still works */
    }
    try {
      const r = await api<RunResponse>("/api/discover", { method: "POST", body: spec });
      setResult(r);
      onDone();
    } catch (e) {
      setError(e);
    } finally {
      setRunning(false);
    }
  };
  const nothingChosen = !spec.sources.length;
  return (
    <div className="flex flex-col gap-6">
      <section aria-label="Search" className="rounded-xl border border-slate-200 bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!nothingChosen && !running) void run();
          }}
        >
          <SearchSpecEditor
            value={spec}
            onChange={setSpec}
            suggestions={roles.slice(0, 4)}
            submit={
              <Button type="submit" variant="primary" loading={running} disabled={nothingChosen} className="h-10 px-5 text-[14px]">
                Search
              </Button>
            }
          />
        </form>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="max-w-2xl text-[12px] text-slate-500">
            {nothingChosen ? "Pick at least one company or source to search. " : ""}CareerOS reads public employer job boards and the services you connect. It never scrapes LinkedIn, Indeed or Glassdoor; add those postings yourself under Add manually.
          </p>
          <Button onClick={() => setSaveOpen(true)} disabled={nothingChosen}>
            Save this search
          </Button>
        </div>
      </section>

      <section aria-label="Results of this search" className="flex flex-col gap-3">
        {running && <LoadingState label={`Reading ${spec.boardTokens.length} company job boards…`} />}
        {!!error && <ErrorState error={error} onRetry={run} />}
        {result && !running && (
          <>
            <RunSummary r={result} companies={spec.boardTokens.length} />
            <ResultsList jobs={rankResults(result.results, spec.query)} onChanged={onDone} emptyText="Nothing matched. Try fewer words, another city, or more companies." />
          </>
        )}
        {!result && !running && !error && (
          <div className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/40 px-6 py-8 text-center">
            <p className="text-[14px] font-medium text-slate-900">Pick a role and some companies, then search</p>
            <p className="mx-auto mt-1 max-w-md text-[13px] text-slate-600">Results are saved, so you can come back to them under All results and save the good ones to Jobs.</p>
          </div>
        )}
      </section>
      <SaveSearchDialog open={saveOpen} onClose={() => setSaveOpen(false)} spec={spec} onSaved={onDone} />
    </div>
  );
}

function ResultsTab({ savedSearchId, setSavedSearchId, version }: { savedSearchId: string; setSavedSearchId: (v: string) => void; version: number }) {
  const [status, setStatus] = useState("");
  const [onlyNew, setOnlyNew] = useState(false);
  const [showDismissed, setShowDismissed] = useState(false);
  const searches = useApi<{ searches: { id: string; name: string }[] }>("/api/saved-searches");
  const url = useMemo(() => {
    const p = new URLSearchParams();
    if (savedSearchId) p.set("savedSearchId", savedSearchId);
    if (status) p.set("status", status);
    if (onlyNew) p.set("onlyNew", "1");
    if (showDismissed) p.set("includeDismissed", "1");
    return `/api/discover?${p.toString()}`;
  }, [savedSearchId, status, onlyNew, showDismissed]);
  const { data, error, isLoading, mutate } = useApi<{ jobs: DiscoveredJob[] }>(url);
  useEffect(() => {
    mutate();
  }, [version, mutate]);
  const newIds = (data?.jobs ?? []).filter((j) => j.isNew).map((j) => j.id);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Saved search">
          {(id) => <Select id={id} value={savedSearchId} onChange={(e) => setSavedSearchId(e.target.value)} options={[{ value: "", label: "All results" }, ...(searches.data?.searches ?? []).map((s) => ({ value: s.id, label: s.name }))]} />}
        </Field>
        <Field label="Posting status">
          {(id) => (
            <Select
              id={id}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[
                { value: "", label: "Any status" },
                { value: "active", label: "Active" },
                { value: "unknown", label: "Not verified" },
                { value: "snippet_unverified", label: "Search result — not confirmed" },
                { value: "expired", label: "Expired" },
                { value: "inaccessible", label: "Inaccessible" },
              ]}
            />
          )}
        </Field>
        <Checkbox label="New only" checked={onlyNew} onChange={setOnlyNew} />
        <Checkbox label="Show dismissed" checked={showDismissed} onChange={setShowDismissed} />
        {newIds.length > 0 && (
          <Button
            onClick={async () => {
              try {
                await api("/api/discover/viewed", { method: "POST", body: { ids: newIds } });
                mutate();
              } catch (e) {
                toast(errorMessage(e), "red");
              }
            }}
          >
            Mark {newIds.length} as seen
          </Button>
        )}
      </div>
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && <ResultsList jobs={data.jobs} onChanged={() => mutate()} />}
    </div>
  );
}

function ManualTab({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({ url: "", text: "", title: "", company: "", location: "" });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: "green" | "amber" | "red"; text: string } | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  return (
    <Section title="Add an opportunity manually" description="Paste a link and/or the description from anywhere (including sites CareerOS does not access automatically).">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Link to posting">{(id) => <Input id={id} type="url" value={form.url} onChange={set("url")} placeholder="https://…" />}</Field>
        <Field label="Job title">{(id) => <Input id={id} value={form.title} onChange={set("title")} />}</Field>
        <Field label="Company">{(id) => <Input id={id} value={form.company} onChange={set("company")} />}</Field>
        <Field label="Location">{(id) => <Input id={id} value={form.location} onChange={set("location")} />}</Field>
        <Field label="Description (optional if a public link is given)" className="sm:col-span-2">
          {(id) => <Textarea id={id} rows={8} value={form.text} onChange={set("text")} />}
        </Field>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button
          variant="primary"
          loading={saving}
          disabled={!form.url.trim() && !form.text.trim()}
          onClick={async () => {
            setSaving(true);
            setMsg(null);
            try {
              const r = await api<{ duplicate: boolean; warnings: string[] }>("/api/discover/manual", { method: "POST", body: { url: form.url || null, text: form.text || null, title: form.title || null, company: form.company || null, location: form.location || null } });
              setMsg(r.duplicate ? { tone: "amber", text: "Already in your results — the existing entry was kept." } : { tone: "green", text: `Added to Results.${r.warnings.length ? " " + r.warnings.join(" ") : ""}` });
              if (!r.duplicate) setForm({ url: "", text: "", title: "", company: "", location: "" });
              onDone();
            } catch (e) {
              setMsg({ tone: "red", text: e instanceof ApiError ? e.message : errorMessage(e) });
            } finally {
              setSaving(false);
            }
          }}
        >
          Add
        </Button>
      </div>
      {msg && (
        <div className="mt-3">
          <Notice tone={msg.tone}>{msg.text}</Notice>
        </div>
      )}
    </Section>
  );
}

export function DiscoverWorkspace() {
  const [tab, setTab] = useState("search");
  const [savedSearchId, setSavedSearchId] = useState("");
  const [version, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  return (
    <div>
      <PageHeader title="Find jobs" description="Search live job boards at companies you choose, plus Adzuna and web search once connected. Every result keeps its source, original link and whether the posting is confirmed." />
      <Tabs
        label="Discover sections"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "search", label: "Search" },
          { id: "results", label: "All results" },
          { id: "saved", label: "Saved searches & alerts" },
          { id: "manual", label: "Add manually" },
        ]}
      />
      <TabPanel id="search" active={tab}>
        <SearchTab onDone={bump} />
      </TabPanel>
      <TabPanel id="results" active={tab}>
        <ResultsTab savedSearchId={savedSearchId} setSavedSearchId={setSavedSearchId} version={version} />
      </TabPanel>
      <TabPanel id="saved" active={tab}>
        <SavedSearches
          onRan={bump}
          onShowResults={(id) => {
            setSavedSearchId(id);
            setTab("results");
          }}
        />
      </TabPanel>
      <TabPanel id="manual" active={tab}>
        <ManualTab onDone={bump} />
      </TabPanel>
    </div>
  );
}
