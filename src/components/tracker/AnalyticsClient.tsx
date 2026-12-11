"use client";
import { useMemo, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, Input, LoadingState, Notice, PageHeader, Section, Select, Table, formatDate, toast } from "@/components/ui";
import { CHANNEL_LABEL } from "@/lib/services/tracker/constants";
import type { AnalyticsResult, Metric } from "@/lib/analytics/metrics";
import { TrackerNav } from "./common";

type Filters = { from: string; to: string; role: string; location: string; channel: string; resumeVersionId: string; company: string };
const EMPTY: Filters = { from: "", to: "", role: "", location: "", channel: "", resumeVersionId: "", company: "" };

function qs(f: Filters) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
  return p.toString();
}

function MetricCard({ m }: { m: Metric }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <p className="text-xs font-medium uppercase text-slate-500">{m.label}</p>
      <p className={m.available ? "mt-1 text-lg font-semibold text-slate-900" : "mt-1 text-lg font-semibold text-slate-400"}>{m.denominator === null ? m.numerator : m.available ? `${Math.round((m.value ?? 0) * 1000) / 10}%` : "Unavailable"}</p>
      {m.denominator !== null && (
        <p className="text-xs text-slate-600">
          {m.numerator} / {m.denominator}
          {!m.available && " — no denominator"}
        </p>
      )}
      <p className="mt-1 text-xs text-slate-500">{m.definition}</p>
    </div>
  );
}

/** FR-26 analytics dashboard: every metric recalculates from the same history when a filter changes. */
export function AnalyticsClient() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const query = qs(filters);
  const data = useApi<{ result: AnalyticsResult; options: { channels: string[]; companies: string[]; resumeVersions: { id: string; label: string }[] } }>(`/api/analytics${query ? `?${query}` : ""}`, { keepPreviousData: true });
  const saved = useApi<{ filters: { id: string; name: string; filters: Partial<Filters>; createdAt: string }[] }>("/api/analytics/filters");
  const [saveName, setSaveName] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const set = (k: keyof Filters, v: string) => setFilters((f) => ({ ...f, [k]: v }));
  const r = data.data?.result;
  const opts = data.data?.options;
  const hasFilters = Object.values(filters).some(Boolean);

  const save = async () => {
    setBusy(true);
    try {
      await api("/api/analytics/filters", { body: { name: saveName, filters } });
      setSaveName("");
      toast("Filter saved");
      void saved.mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!deleting) return;
    try {
      await api(`/api/analytics/filters/${deleting.id}`, { method: "DELETE" });
      setDeleting(null);
      void saved.mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    }
  };

  const resumeLabel = useMemo(() => Object.fromEntries((opts?.resumeVersions ?? []).map((v) => [v.id, v.label])), [opts]);

  return (
    <div>
      <PageHeader title="Application analytics" description="Counts are distinct application attempts from your own history. Rates show their numerator and denominator; a zero denominator is shown as Unavailable." />
      <TrackerNav />
      <Notice tone="neutral" title="Correlation, not causation">
        Differences between channels, resume versions or companies describe your own data. They are not evidence that a channel or resume version caused a better outcome.
      </Notice>

      <Section title="Filters" className="mt-4" actions={<Button onClick={() => setFilters(EMPTY)} disabled={!hasFilters}>Clear filters</Button>}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Applied from" hint="Date cohort uses the applied date">{(id) => <Input id={id} type="date" value={filters.from} onChange={(e) => set("from", e.target.value)} />}</Field>
          <Field label="Applied to">{(id) => <Input id={id} type="date" value={filters.to} onChange={(e) => set("to", e.target.value)} />}</Field>
          <Field label="Role contains">{(id) => <Input id={id} value={filters.role} onChange={(e) => set("role", e.target.value)} />}</Field>
          <Field label="Location contains">{(id) => <Input id={id} value={filters.location} onChange={(e) => set("location", e.target.value)} />}</Field>
          <Field label="Channel">
            {(id) => <Select id={id} value={filters.channel} onChange={(e) => set("channel", e.target.value)} options={[{ value: "", label: "All channels" }, ...(opts?.channels ?? []).map((c) => ({ value: c, label: CHANNEL_LABEL[c] ?? c })), { value: "__unknown", label: "Not recorded" }]} />}
          </Field>
          <Field label="Resume version">
            {(id) => <Select id={id} value={filters.resumeVersionId} onChange={(e) => set("resumeVersionId", e.target.value)} options={[{ value: "", label: "All versions" }, ...(opts?.resumeVersions ?? []).map((v) => ({ value: v.id, label: v.label })), { value: "__none", label: "No file recorded" }]} />}
          </Field>
          <Field label="Company">{(id) => <Select id={id} value={filters.company} onChange={(e) => set("company", e.target.value)} options={[{ value: "", label: "All companies" }, ...(opts?.companies ?? []).map((c) => ({ value: c, label: c }))]} />}</Field>
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
          <Field label="Save current filters as" className="w-64">{(id) => <Input id={id} value={saveName} onChange={(e) => setSaveName(e.target.value)} maxLength={120} />}</Field>
          <Button onClick={save} loading={busy} disabled={!saveName.trim()}>
            Save filter
          </Button>
          <a className="ml-auto rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50" href={`/api/analytics/export${query ? `?${query}` : ""}`} download>
            Export metrics CSV
          </a>
          <a className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50" href={`/api/analytics/export?${query ? `${query}&` : ""}kind=attempts`} download>
            Export attempts CSV
          </a>
        </div>
        {saved.data && saved.data.filters.length > 0 && (
          <div className="mt-3">
            <h3 className="mb-1 text-sm font-medium text-slate-800">Saved filters</h3>
            <ul className="flex flex-wrap gap-2">
              {saved.data.filters.map((s) => (
                <li key={s.id} className="flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-sm">
                  <button type="button" className="text-indigo-700 underline" onClick={() => setFilters({ ...EMPTY, ...s.filters })}>
                    {s.name}
                  </button>
                  <button type="button" aria-label={`Delete saved filter ${s.name}`} className="text-slate-500 hover:text-red-700" onClick={() => setDeleting(s)}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {saved.error && <ErrorState title="Could not load saved filters" error={saved.error} onRetry={() => saved.mutate()} />}
      </Section>

      {data.isLoading && !r && <LoadingState label="Calculating…" />}
      {data.error && <ErrorState error={data.error} onRetry={() => data.mutate()} />}
      {r && (
        <div className="mt-4 flex flex-col gap-4" aria-busy={data.isValidating || undefined}>
          {r.metrics.find((m) => m.key === "attempts")!.numerator === 0 && (
            <EmptyState title={hasFilters ? "No application attempts match these filters" : "No application attempts yet"} description="Metrics appear as you mark applications as applied and record responses, interviews and offers." />
          )}
          <section aria-labelledby="h-metrics">
            <h2 id="h-metrics" className="mb-2 text-base font-semibold text-slate-900">
              Pipeline metrics
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {r.metrics.map((m) => (
                <MetricCard key={m.key} m={m} />
              ))}
            </div>
          </section>
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Stage conversion">
              <Table
                columns={[
                  { key: "stage", label: "Stage" },
                  { key: "num", label: "Reached", className: "text-right" },
                  { key: "den", label: "Of", className: "text-right" },
                  { key: "rate", label: "Conversion", className: "text-right" },
                ]}
                rows={r.conversion.map((m) => ({ __key: m.key, stage: m.label, num: m.numerator, den: m.denominator, rate: m.available ? `${Math.round((m.value ?? 0) * 1000) / 10}%` : <span className="text-slate-500">Unavailable</span> }))}
              />
            </Section>
            <Section title="Response latency">
              <p className="text-sm text-slate-800">{r.latency.display}</p>
              <p className="mt-1 text-xs text-slate-500">Median of known intervals between the applied time and the first response. Responses with an unknown applied date are counted as unknown, not guessed.</p>
              <h3 className="mb-1 mt-4 text-sm font-medium text-slate-800">Outcomes</h3>
              <ul className="flex flex-wrap gap-2">
                {r.outcomes.map((o) => (
                  <li key={o.outcome}>
                    <Badge tone={o.outcome === "accepted" ? "green" : o.outcome === "rejected" ? "red" : "neutral"}>
                      {o.outcome}: {o.count}
                    </Badge>
                  </li>
                ))}
              </ul>
            </Section>
          </div>
          <Section title="Unknowns and data gaps">
            <ul className="list-inside list-disc text-sm text-slate-700">
              <li>Submitted attempts with an unknown applied date: {r.unknowns.appliedDateUnknown}</li>
              {Object.values(filters).some(Boolean) && (filters.from || filters.to) && <li>Excluded from the date cohort because the applied date is unknown: {r.unknowns.excludedFromCohortUnknownDate}</li>}
              <li>Attempts that progressed (response/interview/offer) but were never marked applied: {r.unknowns.progressedWithoutAppliedRecord}</li>
              <li>Submitted attempts without a recorded channel: {r.unknowns.channelUnknown}</li>
            </ul>
            <ul className="mt-2 space-y-1 text-xs text-slate-500">
              {r.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </Section>
          {r.attempts.length > 0 && (
            <Section title="Attempts behind these numbers">
              <Table
                columns={[
                  { key: "job", label: "Job" },
                  { key: "channel", label: "Channel" },
                  { key: "resume", label: "Resume version" },
                  { key: "applied", label: "Applied" },
                  { key: "flags", label: "Reached" },
                  { key: "outcome", label: "Outcome" },
                ]}
                rows={r.attempts.map((a) => ({
                  __key: a.attemptId,
                  job: `${a.jobTitle}${a.companyName ? ` — ${a.companyName}` : ""}${a.attemptNo > 1 ? ` (attempt #${a.attemptNo})` : ""}`,
                  channel: a.channel ? (CHANNEL_LABEL[a.channel] ?? a.channel) : "Not recorded",
                  resume: a.submittedResumeVersionId ? (resumeLabel[a.submittedResumeVersionId] ?? "Recorded") : "—",
                  applied: !a.submitted ? "Not marked applied" : a.appliedTime ? formatDate(a.appliedTime) : "Date unknown",
                  flags: [a.responded && "response", a.interviewed && "interview", a.finalRound && "final", a.offered && "offer"].filter(Boolean).join(", ") || "—",
                  outcome: a.outcome,
                }))}
              />
            </Section>
          )}
        </div>
      )}
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} danger title="Delete saved filter?" confirmLabel="Delete" impact={<p>“{deleting?.name}” will be removed. Your application data is not affected.</p>} />
    </div>
  );
}
