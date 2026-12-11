"use client";
import { useState } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, Notice, Select, formatDate, toast } from "@/components/ui";
import { SearchSpecEditor } from "./SearchSpecEditor";
import type { SearchSpec } from "./types";

interface SavedSearch {
  id: string;
  name: string;
  query: string;
  filters: SearchSpec["filters"];
  sourceKinds: string[];
  boardTokens: SearchSpec["boardTokens"];
  cadence: "manual" | "daily" | "weekly";
  schedulerEnabled: boolean;
  emailAlerts: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastError: string | null;
  counts: { total: number; isNew: number };
  lastRun: { status: string; startedAt: string; result: Record<string, any> } | null;
}
interface ListResponse {
  searches: SavedSearch[];
  schedulerOptIn: boolean;
  emailAlerts: { ok: boolean; reason: string | null };
}

const RUN_TONE: Record<string, "green" | "amber" | "red" | "blue" | "neutral"> = { succeeded: "green", partial: "amber", failed: "red", running: "blue" };

export function SaveSearchDialog({ open, onClose, spec, onSaved }: { open: boolean; onClose: () => void; spec: SearchSpec; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [cadence, setCadence] = useState<"manual" | "daily" | "weekly">("manual");
  const [scheduler, setScheduler] = useState(false);
  const [email, setEmail] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Save this search"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={saving}
            onClick={async () => {
              setSaving(true);
              setErr(null);
              try {
                await api("/api/saved-searches", { method: "POST", body: { ...spec, name: name || spec.query || "Saved search", cadence, schedulerEnabled: cadence !== "manual" && scheduler, emailAlerts: email } });
                toast("Saved search created");
                onSaved();
                onClose();
              } catch (e) {
                setErr(errorMessage(e));
              } finally {
                setSaving(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Name" required>
          {(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder={spec.query || "My search"} />}
        </Field>
        <Field label="Cadence">
          {(id) => (
            <Select
              id={id}
              value={cadence}
              onChange={(e) => setCadence(e.target.value as typeof cadence)}
              options={[
                { value: "manual", label: "Manual only" },
                { value: "daily", label: "Daily" },
                { value: "weekly", label: "Weekly" },
              ]}
            />
          )}
        </Field>
        <Checkbox label="Run automatically on this cadence (also requires the scheduler opt-in in Settings → Integrations)" checked={scheduler} disabled={cadence === "manual"} onChange={setScheduler} />
        <Checkbox label="Email me new matches (requires email alerts opt-in and SMTP in Settings → Integrations)" checked={email} onChange={setEmail} />
        {err && <ErrorState error={err} />}
      </div>
    </Dialog>
  );
}

export function SavedSearches({ onShowResults, onRan }: { onShowResults: (id: string) => void; onRan: () => void }) {
  const { data, error, isLoading, mutate } = useApi<ListResponse>("/api/saved-searches");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<SavedSearch | null>(null);
  const [editSpec, setEditSpec] = useState<SearchSpec | null>(null);
  const [deleting, setDeleting] = useState<SavedSearch | null>(null);

  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  const patch = async (s: SavedSearch, body: Record<string, unknown>) => {
    try {
      await api(`/api/saved-searches/${s.id}`, { method: "PATCH", body });
      mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {!data.schedulerOptIn && (
        <Notice tone="amber" title="Scheduled runs are off">
          Saved searches only run when you click “Run now” until you opt in to the scheduler.{" "}
          <Button
            variant="ghost"
            className="underline"
            onClick={async () => {
              try {
                await api("/api/scheduler", { method: "PATCH", body: { schedulerOptIn: true } });
                toast("Scheduler enabled");
                mutate();
              } catch (e) {
                toast(errorMessage(e), "red");
              }
            }}
          >
            Enable scheduled runs
          </Button>
          <span className="block text-xs">Scheduled work only runs while CareerOS is running.</span>
        </Notice>
      )}
      {!data.emailAlerts.ok && (
        <Notice tone="neutral">
          Email alerts unavailable: {data.emailAlerts.reason}{" "}
          <Link className="underline" href="/settings?tab=integrations">
            Settings → Integrations
          </Link>
        </Notice>
      )}
      {!data.searches.length && <EmptyState title="No saved searches" description="Run a search on the Search tab, then choose “Save this search”." />}
      <ul className="flex flex-col gap-2">
        {data.searches.map((s) => (
          <li key={s.id} className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {s.name} {s.counts.isNew > 0 && <Badge tone="blue">{s.counts.isNew} new</Badge>}
                </h3>
                <p className="text-sm text-slate-600">
                  “{s.query || "(no query)"}” · {s.sourceKinds.join(", ")}
                  {s.boardTokens.length ? ` · boards: ${s.boardTokens.map((t) => `${t.provider}:${t.token}`).join(", ")}` : ""}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Last run: {s.lastRunAt ? formatDate(s.lastRunAt, true) : "never"} {s.lastRun && <Badge tone={RUN_TONE[s.lastRun.status] ?? "neutral"}>{s.lastRun.status}</Badge>} · Next run:{" "}
                  {s.schedulerEnabled && s.cadence !== "manual" ? (data.schedulerOptIn ? (s.nextRunAt ? formatDate(s.nextRunAt, true) : "at the next scheduler check") : "paused — scheduler opt-in is off") : "manual only"} · {s.counts.total} result(s)
                </p>
                {s.lastError && (
                  <p className="mt-1 text-xs text-red-700" role="alert">
                    Last error: {s.lastError}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  variant="primary"
                  loading={busy === s.id}
                  onClick={async () => {
                    setBusy(s.id);
                    try {
                      const r = await api<{ status: string; error: string | null; result: { inserted: number } | null }>(`/api/saved-searches/${s.id}/run`, { method: "POST" });
                      toast(r.status === "failed" ? `Run failed: ${r.error}` : `${r.result?.inserted ?? 0} new result(s)${r.status === "partial" ? " — some sources failed" : ""}`, r.status === "failed" ? "red" : "green");
                      mutate();
                      onRan();
                    } catch (e) {
                      toast(errorMessage(e), "red");
                    } finally {
                      setBusy(null);
                    }
                  }}
                >
                  Run now
                </Button>
                <Button onClick={() => onShowResults(s.id)}>Show results</Button>
                <Button
                  onClick={() => {
                    setEditing(s);
                    setEditSpec({ query: s.query, sources: s.sourceKinds, boardTokens: s.boardTokens, filters: s.filters ?? {} });
                  }}
                >
                  Edit
                </Button>
                <Button variant="ghost" onClick={() => setDeleting(s)}>
                  Delete
                </Button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-2">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                Cadence
                <select className="rounded-md border border-slate-300 px-2 py-1 text-sm" value={s.cadence} onChange={(e) => patch(s, { cadence: e.target.value, ...(e.target.value === "manual" ? { schedulerEnabled: false } : {}) })}>
                  <option value="manual">Manual</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                </select>
              </label>
              <Checkbox label="Scheduled runs" checked={s.schedulerEnabled} disabled={s.cadence === "manual"} onChange={(v) => patch(s, { schedulerEnabled: v })} />
              <Checkbox label="Email alerts" checked={s.emailAlerts} onChange={(v) => patch(s, { emailAlerts: v })} />
            </div>
          </li>
        ))}
      </ul>
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={`Edit “${editing?.name ?? ""}”`}
        wide
        footer={
          <>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                if (!editing || !editSpec) return;
                await patch(editing, { query: editSpec.query, sources: editSpec.sources, boardTokens: editSpec.boardTokens, filters: editSpec.filters });
                setEditing(null);
              }}
            >
              Save changes
            </Button>
          </>
        }
      >
        {editSpec && <SearchSpecEditor value={editSpec} onChange={setEditSpec} />}
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete saved search?"
        danger
        confirmLabel="Delete"
        impact={<p>“{deleting?.name}” and its schedule will be removed. Results it found stay in your Results list.</p>}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await api(`/api/saved-searches/${deleting.id}`, { method: "DELETE" });
            setDeleting(null);
            mutate();
          } catch (e) {
            toast(errorMessage(e), "red");
          }
        }}
      />
    </div>
  );
}
