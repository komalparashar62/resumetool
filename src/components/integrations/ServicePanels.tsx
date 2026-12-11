"use client";
import { useEffect, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, ErrorState, Field, Input, LoadingState, Notice, Section, Select, Table, formatDate, toast } from "@/components/ui";

export interface SmtpStatus {
  configured: boolean;
  status: string;
  host: string | null;
  port: number | null;
  secure: boolean;
  user: string | null;
  from: string | null;
  alertTo: string | null;
  passwordSet: boolean;
  lastTestedAt: string | null;
  lastError: string | null;
}
export interface AdzunaStatus {
  configured: boolean;
  origin: "settings" | "env" | null;
  appId: string | null;
  keyMasked: string | null;
  status: string;
  lastTestedAt: string | null;
  lastError: string | null;
}
export interface OptIns {
  schedulerOptIn: boolean;
  emailAlertsOptIn: boolean;
  periodicEmailSyncOptIn: boolean;
}

const statusTone = (s: string) => (s === "connected" || s === "env" ? "green" : s === "error" ? "red" : s === "not_configured" ? "neutral" : "amber");
const statusText = (s: string) => ({ connected: "Working", env: "From environment", error: "Error", not_configured: "Not configured", untested: "Saved — not tested", revoked: "Removed" })[s] ?? s;

async function setOptIn(patch: Partial<OptIns>, onChanged: () => void) {
  try {
    await api("/api/scheduler", { method: "PATCH", body: patch });
    onChanged();
  } catch (e) {
    toast(errorMessage(e), "red");
  }
}

export function SmtpPanel({ smtp, optIns, onChanged }: { smtp: SmtpStatus; optIns: OptIns; onChanged: () => void }) {
  const [f, setF] = useState({ host: smtp.host ?? "", port: String(smtp.port ?? 587), secure: smtp.secure, user: smtp.user ?? "", from: smtp.from ?? "", alertTo: smtp.alertTo ?? "", password: "" });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    setF((x) => ({ ...x, host: smtp.host ?? x.host, from: smtp.from ?? x.from }));
  }, [smtp.host, smtp.from]);
  return (
    <Section title="Email alerts (SMTP)" description="Optional. Used only to email YOU new saved-search matches when you opt in. CareerOS never sends email to anyone else." actions={<Badge tone={statusTone(smtp.status)}>{statusText(smtp.status)}</Badge>}>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="SMTP host">{(id) => <Input id={id} value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} placeholder="smtp.example.com" />}</Field>
        <Field label="Port">{(id) => <Input id={id} type="number" value={f.port} onChange={(e) => setF({ ...f, port: e.target.value })} />}</Field>
        <Field label="Username">{(id) => <Input id={id} value={f.user} onChange={(e) => setF({ ...f, user: e.target.value })} autoComplete="off" />}</Field>
        <Field label="Password" hint={smtp.passwordSet ? "Saved — leave blank to keep." : undefined}>
          {(id) => <Input id={id} type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" />}
        </Field>
        <Field label="From address">{(id) => <Input id={id} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} placeholder="CareerOS <me@example.com>" />}</Field>
        <Field label="Send alerts to" hint="Defaults to your account email.">{(id) => <Input id={id} type="email" value={f.alertTo} onChange={(e) => setF({ ...f, alertTo: e.target.value })} />}</Field>
        <div className="flex items-end">
          <Checkbox label="Use TLS (port 465)" checked={f.secure} onChange={(v) => setF({ ...f, secure: v })} />
        </div>
      </div>
      {smtp.lastError && (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {smtp.lastError}
        </p>
      )}
      {smtp.lastTestedAt && !smtp.lastError && <p className="mt-2 text-xs text-slate-500">Last successful send: {formatDate(smtp.lastTestedAt, true)}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="primary"
          loading={saving}
          disabled={!f.host || !f.from}
          onClick={async () => {
            setSaving(true);
            try {
              await api("/api/integrations/smtp", { method: "PUT", body: { host: f.host, port: Number(f.port) || 587, secure: f.secure, user: f.user, from: f.from, alertTo: f.alertTo || null, password: f.password || null } });
              setF({ ...f, password: "" });
              toast("SMTP settings saved");
              onChanged();
            } catch (e) {
              toast(errorMessage(e), "red");
            } finally {
              setSaving(false);
            }
          }}
        >
          Save
        </Button>
        <Button
          loading={testing}
          disabled={!smtp.configured}
          onClick={async () => {
            setTesting(true);
            try {
              const r = await api<{ to: string }>("/api/integrations/smtp/test", { method: "POST" });
              toast(`Test email sent to ${r.to}`);
            } catch (e) {
              toast(errorMessage(e), "red");
            } finally {
              setTesting(false);
              onChanged();
            }
          }}
        >
          Send test email
        </Button>
        {smtp.configured && (
          <Button variant="ghost" onClick={() => setRemoving(true)}>
            Remove
          </Button>
        )}
      </div>
      <div className="mt-3 border-t border-slate-100 pt-3">
        <Checkbox label="Email me new matches for saved searches that have email alerts turned on" checked={optIns.emailAlertsOptIn} onChange={(v) => setOptIn({ emailAlertsOptIn: v }, onChanged)} />
        {optIns.emailAlertsOptIn && !smtp.configured && <p className="ml-6 text-xs text-amber-800">Alerts will not be sent until SMTP is configured.</p>}
      </div>
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        danger
        title="Remove SMTP settings?"
        confirmLabel="Remove"
        impact={<p>The stored password is deleted and no alert emails will be sent.</p>}
        onConfirm={async () => {
          try {
            await api("/api/integrations/smtp", { method: "DELETE" });
            setRemoving(false);
            onChanged();
          } catch (e) {
            toast(errorMessage(e), "red");
          }
        }}
      />
    </Section>
  );
}

export function AdzunaPanel({ adzuna, onChanged }: { adzuna: AdzunaStatus; onChanged: () => void }) {
  const [appId, setAppId] = useState(adzuna.origin === "settings" ? (adzuna.appId ?? "") : "");
  const [appKey, setAppKey] = useState("");
  const [country, setCountry] = useState("gb");
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <Section title="Adzuna job search API" description="Optional permitted job API for Discover. Get a free App ID and key at developer.adzuna.com." actions={<Badge tone={statusTone(adzuna.status)}>{statusText(adzuna.status)}</Badge>}>
      {adzuna.origin === "env" ? (
        <p className="text-sm text-slate-700">Using ADZUNA_APP_ID / ADZUNA_APP_KEY from the environment (key {adzuna.keyMasked}).</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="App ID">{(id) => <Input id={id} value={appId} onChange={(e) => setAppId(e.target.value)} autoComplete="off" />}</Field>
          <Field label="App key" hint={adzuna.keyMasked ? `Saved (${adzuna.keyMasked}) — leave blank to keep.` : undefined}>
            {(id) => <Input id={id} type="password" value={appKey} onChange={(e) => setAppKey(e.target.value)} autoComplete="new-password" />}
          </Field>
        </div>
      )}
      {adzuna.lastError && (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {adzuna.lastError}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        {adzuna.origin !== "env" && (
          <Button
            variant="primary"
            loading={busy === "save"}
            disabled={!appId.trim() || (!appKey && !adzuna.keyMasked)}
            onClick={async () => {
              setBusy("save");
              try {
                await api("/api/integrations/adzuna", { method: "PUT", body: { appId, appKey: appKey || null } });
                setAppKey("");
                toast("Adzuna credentials saved");
                onChanged();
              } catch (e) {
                toast(errorMessage(e), "red");
              } finally {
                setBusy(null);
              }
            }}
          >
            Save
          </Button>
        )}
        <Field label="Test country">
          {(id) => (
            <Select
              id={id}
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              options={["gb", "us", "ca", "de", "au", "nl", "sg", "in"].map((c) => ({ value: c, label: c.toUpperCase() }))}
            />
          )}
        </Field>
        <Button
          loading={busy === "test"}
          disabled={!adzuna.configured}
          onClick={async () => {
            setBusy("test");
            try {
              const r = await api<{ ok: boolean; message: string }>("/api/integrations/adzuna/test", { method: "POST", body: { country } });
              toast(r.message, r.ok ? "green" : "red");
              onChanged();
            } catch (e) {
              toast(errorMessage(e), "red");
            } finally {
              setBusy(null);
            }
          }}
        >
          Test
        </Button>
        {adzuna.origin === "settings" && (
          <Button
            variant="ghost"
            onClick={async () => {
              try {
                await api("/api/integrations/adzuna", { method: "DELETE" });
                setAppId("");
                onChanged();
              } catch (e) {
                toast(errorMessage(e), "red");
              }
            }}
          >
            Remove
          </Button>
        )}
      </div>
    </Section>
  );
}

interface SchedulerStatus {
  note: string;
  running: boolean;
  processStartedAt: string | null;
  lastTickAt: string | null;
  lastTickError: string | null;
  tickIntervalMinutes: number;
  emailSyncIntervalHours: number;
  optIns: OptIns;
  searches: { id: string; name: string; cadence: string; lastRunAt: string | null; nextRunAt: string | null; lastError: string | null; activeNow: boolean }[];
  recentRuns: { id: string; kind: string; name: string | null; status: string; startedAt: string; finishedAt: string | null; error: string | null; trigger: string | null }[];
  recentErrors: { id: string; kind: string; name: string | null; startedAt: string; error: string | null }[];
}

export function SchedulerPanel({ version, onChanged }: { version: number; onChanged: () => void }) {
  const { data, error, isLoading, mutate } = useApi<SchedulerStatus>(`/api/scheduler?v=${version}`);
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  return (
    <Section title="Scheduler" description="Runs opted-in saved searches and periodic Gmail sync." actions={<Badge tone={data.optIns.schedulerOptIn ? "green" : "neutral"}>{data.optIns.schedulerOptIn ? "Opted in" : "Off"}</Badge>}>
      <Notice tone="blue">{data.note}</Notice>
      <div className="mt-3 flex flex-col gap-2">
        <Checkbox
          label="Run saved searches automatically on their cadence (each search must also have “Scheduled runs” enabled)"
          checked={data.optIns.schedulerOptIn}
          onChange={async (v) => {
            await setOptIn({ schedulerOptIn: v }, onChanged);
            mutate();
          }}
        />
        <p className="text-xs text-slate-600">
          Process scheduler: {data.running ? `running (checks every ${data.tickIntervalMinutes} min)` : "not running in this process (e.g. tests or build)"} · last check: {data.lastTickAt ? formatDate(data.lastTickAt, true) : "not yet"}
          {data.lastTickError ? ` · error: ${data.lastTickError}` : ""}
        </p>
      </div>
      <h3 className="mt-4 text-sm font-semibold">Scheduled saved searches</h3>
      <Table
        columns={[
          { key: "name", label: "Search" },
          { key: "cadence", label: "Cadence" },
          { key: "last", label: "Last run" },
          { key: "next", label: "Next run" },
          { key: "error", label: "Last error" },
        ]}
        empty={<p className="p-2 text-sm text-slate-500">No saved searches have scheduled runs enabled (Discover → Saved searches).</p>}
        rows={data.searches.map((s) => ({
          __key: s.id,
          name: s.name,
          cadence: s.cadence,
          last: s.lastRunAt ? formatDate(s.lastRunAt, true) : "never",
          next: s.activeNow ? (s.nextRunAt ? formatDate(s.nextRunAt, true) : "next check") : "paused (opt-in off)",
          error: s.lastError ? <span className="text-red-700">{s.lastError}</span> : "—",
        }))}
      />
      <h3 className="mt-4 text-sm font-semibold">Recent runs</h3>
      <Table
        columns={[
          { key: "what", label: "What" },
          { key: "trigger", label: "Trigger" },
          { key: "status", label: "Status" },
          { key: "when", label: "Started" },
          { key: "error", label: "Error" },
        ]}
        empty={<p className="p-2 text-sm text-slate-500">No runs yet.</p>}
        rows={data.recentRuns.slice(0, 10).map((r) => ({
          __key: r.id,
          what: r.name ?? r.kind,
          trigger: r.trigger ?? "—",
          status: <Badge tone={r.status === "succeeded" ? "green" : r.status === "partial" ? "amber" : r.status === "failed" ? "red" : "blue"}>{r.status}</Badge>,
          when: formatDate(r.startedAt, true),
          error: r.error ? <span className="text-red-700">{r.error}</span> : "—",
        }))}
      />
    </Section>
  );
}
