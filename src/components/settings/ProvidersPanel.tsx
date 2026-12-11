"use client";
import { useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, ErrorState, Field, Input, LoadingState, Notice, Section, Select, formatDate, toast } from "@/components/ui";

interface Connection {
  id: string;
  kind: string;
  provider: string;
  status: string;
  config: Record<string, any>;
  keyHint: string | null;
  consentAt: string | null;
  lastTestedAt: string | null;
  lastError: string | null;
}
interface CatalogEntry {
  kind: "ai" | "search";
  label: string;
  needsKey: boolean;
  defaultModel?: string;
  models?: readonly string[];
  docs: string;
}
interface ProvidersResponse {
  connections: Connection[];
  catalog: Record<string, CatalogEntry>;
  status: {
    ai: { configured: boolean; provider: string | null; model: string | null; source: string | null; isFixture: boolean };
    search: { configured: boolean; provider: string | null; isFixture: boolean };
    fixtureMode: boolean;
    env: Record<string, boolean>;
  };
}

const STATUS_TONE: Record<string, "green" | "red" | "amber" | "neutral"> = { connected: "green", error: "red", untested: "amber", revoked: "neutral" };

export function ProvidersPanel() {
  const { data, error, isLoading, mutate } = useApi<ProvidersResponse>("/api/settings/providers");
  if (isLoading) return <LoadingState label="Loading providers…" />;
  if (error || !data) return <ErrorState error={error} onRetry={() => mutate()} />;
  const { status } = data;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Current status">
        <ul className="flex flex-col gap-1 text-sm">
          <li>
            AI:{" "}
            {status.ai.configured ? (
              <>
                <Badge tone={status.ai.isFixture ? "red" : "green"}>{status.ai.isFixture ? "Test fixtures" : "Configured"}</Badge> {status.ai.provider} · {status.ai.model}{" "}
                <span className="text-slate-500">({status.ai.source === "env" ? "from environment variable" : "from Settings"})</span>
              </>
            ) : (
              <Badge tone="amber">Not configured — AI drafting is unavailable; manual editing works</Badge>
            )}
          </li>
          <li>
            Web search:{" "}
            {status.search.configured ? (
              <>
                <Badge tone={status.search.isFixture ? "red" : "green"}>{status.search.isFixture ? "Test fixtures" : "Configured"}</Badge> {status.search.provider}
              </>
            ) : (
              <Badge tone="amber">Not configured — company research accepts pasted sources instead</Badge>
            )}
          </li>
        </ul>
        <p className="mt-2 text-xs text-slate-500">
          Keys are encrypted on this computer and never shown again. Only the minimum text a task needs is sent to the provider you choose. Providers bill you directly; CareerOS estimates
          cost per task (see Usage).
        </p>
      </Section>
      {(["ai", "search"] as const).map((kind) => (
        <Section key={kind} title={kind === "ai" ? "AI providers" : "Web search providers"}>
          <div className="flex flex-col gap-4">
            {Object.entries(data.catalog)
              .filter(([, c]) => c.kind === kind)
              .map(([id, c]) => (
                <ProviderCard key={id} id={id} entry={c} conn={data.connections.find((x) => x.provider === id)} envSet={!!status.env[id]} onChange={() => mutate()} />
              ))}
          </div>
        </Section>
      ))}
    </div>
  );
}

function ProviderCard({ id, entry, conn, envSet, onChange }: { id: string; entry: CatalogEntry; conn?: Connection; envSet: boolean; onChange: () => void }) {
  const live = conn && conn.status !== "revoked";
  const [editing, setEditing] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState<string>((conn?.config?.model as string) ?? entry.defaultModel ?? "");
  const [active, setActive] = useState<boolean>(conn?.config?.active ?? true);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  async function save() {
    setBusy("save");
    try {
      await api("/api/settings/providers", { body: { provider: id, apiKey: apiKey || null, model: entry.defaultModel ? model || null : null, active, consent } });
      toast(`${entry.label} saved`);
      setApiKey("");
      setEditing(false);
      setConsent(false);
      onChange();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  }
  async function test() {
    setBusy("test");
    try {
      const r = await api<{ ok: boolean; message: string }>(`/api/settings/providers/${id}/test`, { body: {} });
      toast(r.ok ? `Connection works: ${r.message}` : `Test failed: ${r.message}`, r.ok ? "green" : "red");
      onChange();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  }
  async function revoke() {
    setBusy("revoke");
    try {
      await api(`/api/settings/providers/${id}`, { method: "DELETE" });
      toast(`${entry.label} disconnected; the stored key was deleted`);
      setConfirmRevoke(false);
      onChange();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="rounded-md border border-slate-200 p-3" data-testid={`provider-${id}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium text-slate-900">{entry.label}</p>
          <p className="text-xs text-slate-500">
            {live ? (
              <>
                <Badge tone={STATUS_TONE[conn!.status] ?? "neutral"}>{conn!.status}</Badge> {conn!.config?.active ? "Active" : "Inactive"}
                {conn!.keyHint && <> · key {conn!.keyHint}</>}
                {conn!.config?.model && <> · model {conn!.config.model}</>}
                {conn!.lastTestedAt && <> · tested {formatDate(conn!.lastTestedAt, true)}</>}
              </>
            ) : envSet ? (
              "Configured with an environment variable (.env.local). Saving here overrides it."
            ) : (
              "Not connected"
            )}
          </p>
          {live && conn!.lastError && <p className="text-xs text-red-700">{conn!.lastError}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {live && (
            <>
              <Button loading={busy === "test"} onClick={test}>
                Test
              </Button>
              <Button variant="danger" onClick={() => setConfirmRevoke(true)}>
                Disconnect
              </Button>
            </>
          )}
          <Button onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
            {live ? "Edit" : "Connect"}
          </Button>
        </div>
      </div>
      {editing && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {entry.needsKey && (
            <Field label="API key" hint={live ? "Leave blank to keep the saved key." : <a className="underline" href={entry.docs} target="_blank" rel="noreferrer">Where do I get a key?</a>}>
              {(fid) => <Input id={fid} type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />}
            </Field>
          )}
          {entry.defaultModel && (
            <Field label="Model" hint="Use a model your account can access.">
              {(fid) =>
                entry.models && entry.models.length ? (
                  <Select id={fid} value={model} onChange={(e) => setModel(e.target.value)} options={entry.models.map((m) => ({ value: m, label: m }))} />
                ) : (
                  <Input id={fid} value={model} onChange={(e) => setModel(e.target.value)} />
                )
              }
            </Field>
          )}
          <div className="sm:col-span-2 flex flex-col gap-2">
            <Checkbox label={`Use this as the active ${entry.kind === "ai" ? "AI" : "search"} provider`} checked={active} onChange={setActive} />
            <Checkbox
              label="I allow CareerOS to send the minimum necessary text for each task to this provider (job descriptions, approved career facts; never passwords). I understand the provider's own data policy applies."
              checked={consent}
              onChange={setConsent}
            />
            <div>
              <Button variant="primary" loading={busy === "save"} disabled={!consent} onClick={save}>
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirmRevoke}
        onClose={() => setConfirmRevoke(false)}
        onConfirm={revoke}
        loading={busy === "revoke"}
        danger
        title={`Disconnect ${entry.label}?`}
        confirmLabel="Disconnect"
        impact={
          <Notice tone="amber">
            The stored key is deleted from this computer and CareerOS stops using this provider. Existing drafts and analyses are kept. To revoke the key itself, also delete it in the
            provider&apos;s console.
          </Notice>
        }
      />
    </div>
  );
}
