"use client";
import React, { useState } from "react";
import { Button, Checkbox, EmptyState, ErrorState, FixtureLabel, Notice, Section } from "@/components/ui";
import { api, ApiError, errorMessage, useApi } from "@/lib/client/api";
import { RecordSection } from "./RecordSection";

/** Story bank (FR-04): STAR stories with evidence references, plus optional AI drafting from approved evidence. */
export function StoriesPanel() {
  const ev = useApi<{ items: any[] }>("/api/evidence?status=approved");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<unknown>(null);
  const [listKey, setListKey] = useState(0);
  const approved = (ev.data?.items ?? []).filter((e) => !e.invalidatedReason);
  const draft = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await api("/api/stories/draft", { body: { evidenceIds: selected } });
      setResult(r);
      setSelected([]);
      setListKey((k) => k + 1);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const notConfigured = error instanceof ApiError && error.code === "provider_not_configured";
  return (
    <div className="flex flex-col gap-4">
      <Section title="Draft a story from evidence" description="Select approved evidence and let AI draft a STAR story. The result stays empty when your evidence records no result — nothing is invented. Drafts need your approval.">
        {ev.isLoading ? null : ev.error ? (
          <ErrorState error={ev.error} onRetry={() => ev.mutate()} />
        ) : approved.length === 0 ? (
          <EmptyState title="No approved evidence yet" description="Approve evidence first, or write a story manually below." />
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-md border border-slate-200 p-2">
              {approved.map((e) => (
                <Checkbox key={e.id} label={e.claim} checked={selected.includes(e.id)} onChange={(on) => setSelected((s) => (on ? [...s, e.id] : s.filter((x) => x !== e.id)))} />
              ))}
            </div>
            <div>
              <Button variant="primary" disabled={!selected.length} loading={busy} onClick={draft}>
                Draft story ({selected.length} selected)
              </Button>
            </div>
          </div>
        )}
        {notConfigured ? (
          <div className="mt-3">
            <Notice tone="amber" title="AI drafting unavailable">No AI provider is configured. Write your story manually with “Add story” below.</Notice>
          </div>
        ) : error ? (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {errorMessage(error)}
          </p>
        ) : null}
        {result && (
          <div className="mt-3">
            <Notice tone="green" title="Draft story created">
              “{result.story.title}” was saved as a draft below. <FixtureLabel isFixture={result.isFixture} />
              {!result.hasResult && <span className="mt-1 block">Result: not recorded — the selected evidence has no recorded result.</span>}
              {result.flags.length > 0 && (
                <ul className="mt-1 list-disc pl-5">
                  {result.flags.map((f: string, i: number) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              )}
            </Notice>
          </div>
        )}
      </Section>
      <RecordSection key={listKey} type="stories" description="Situation, task, action and result, with evidence references, tags and the interview questions each story answers. Stories citing changed evidence are flagged stale." />
    </div>
  );
}
