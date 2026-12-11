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

function RunSummary({ r }: { r: RunResponse }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-slate-700" role="status">
        {r.fetched} fetched · {r.matched} matched filters · <b>{r.inserted} new</b> · {r.refreshed} already known · {r.duplicates} duplicate(s) skipped
      </p>
      {r.errors.length > 0 && (
        <Notice tone="amber" title={r.inserted || r.refreshed ? "Some sources failed (partial results)" : "Sources failed"}>
          <ul className="list-disc pl-5">
            {r.errors.map((e, i) => (
              <li key={i}>
                <b>{e.source}</b>: {e.message}
              </li>
            ))}
          </ul>
        </Notice>
      )}
    </div>
  );
}

function SearchTab({ onDone }: { onDone: () => void }) {
  const [spec, setSpec] = useState<SearchSpec>(EMPTY_SPEC);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const run = async () => {
    setRunning(true);
    setError(null);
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
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,26rem)_1fr]">
      <Section title="Search">
        <SearchSpecEditor value={spec} onChange={setSpec} />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" loading={running} onClick={run} disabled={!spec.sources.length}>
            Search
          </Button>
          <Button onClick={() => setSaveOpen(true)} disabled={!spec.sources.length}>
            Save this search
          </Button>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          CareerOS uses permitted job APIs, public employer job boards and your search provider only. It never scrapes LinkedIn, Indeed or Glassdoor — open those links yourself and add them manually.
        </p>
      </Section>
      <Section title="Results of this search">
        {running && <LoadingState label="Searching sources…" />}
        {!!error && <ErrorState error={error} onRetry={run} />}
        {result && !running && (
          <div className="flex flex-col gap-3">
            <RunSummary r={result} />
            <ResultsList jobs={result.results} onChanged={onDone} emptyText="No results matched your filters." />
          </div>
        )}
        {!result && !running && !error && <p className="text-sm text-slate-600">Choose sources and filters, then click Search. Results are saved so you can come back to them.</p>}
      </Section>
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
      <PageHeader title="Discover" description="Find opportunities from permitted job APIs, public employer boards and web search. Every result keeps its source, original link and verification status." />
      <Tabs
        label="Discover sections"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: "search", label: "Search" },
          { id: "results", label: "Results" },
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
