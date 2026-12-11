"use client";
import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Badge, Button, Checkbox, ConfirmDialog, CopyButton, Field, Input, KeyValue, Notice, Section, formatDate, toast } from "@/components/ui";

export interface GoogleStatus {
  clientConfigured: boolean;
  clientOrigin: "settings" | "env" | null;
  clientId: string | null;
  clientSecretMasked: string | null;
  redirectUri: string;
  requestedScopes: string[];
  connected: boolean;
  status: string;
  scopes: string[];
  missingScopes: string[];
  consentAt: string | null;
  lastSyncAt: string | null;
  nextSyncAt: string | null;
  lastSyncCount: number | null;
  lastSyncError: string | null;
  lastError: string | null;
  periodicSyncOptIn: boolean;
  blocker: string | null;
  blockerMessage: string | null;
}

const SCOPE_LABEL: Record<string, string> = {
  "https://www.googleapis.com/auth/gmail.readonly": "Gmail — read-only (CareerOS reads sender, subject, date and snippet of recruiting-related messages)",
  "https://www.googleapis.com/auth/calendar.events": "Calendar events — create/update only the interview events you confirm",
};

export function GooglePanel({ google, onChanged }: { google: GoogleStatus; onChanged: () => void }) {
  const [clientId, setClientId] = useState(google.clientOrigin === "settings" ? (google.clientId ?? "") : "");
  const [clientSecret, setClientSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);

  const statusBadge = google.connected ? <Badge tone="green">Connected</Badge> : google.blocker === "missing_client_credentials" ? <Badge>Not configured</Badge> : google.blocker === "reconnect_required" ? <Badge tone="red">Reconnect required</Badge> : <Badge tone="amber">Not connected</Badge>;

  return (
    <Section title="Google — Gmail & Calendar" description="Optional. Uses Google's official OAuth consent with the minimum scopes. Tokens are encrypted on this server and never sent to your browser." actions={statusBadge}>
      <div className="flex flex-col gap-3">
        {google.blockerMessage && <Notice tone={google.blocker === "reconnect_required" ? "red" : "amber"}>{google.blockerMessage}</Notice>}
        <KeyValue
          items={[
            { label: "Requested permissions", value: <ul className="list-disc pl-5">{google.requestedScopes.map((s) => <li key={s}>{SCOPE_LABEL[s] ?? s}</li>)}</ul> },
            { label: "Granted", value: google.connected ? (google.scopes.length ? google.scopes.map((s) => SCOPE_LABEL[s]?.split(" — ")[0] ?? s).join(", ") : "—") : "—" },
            ...(google.missingScopes.length ? [{ label: "Missing", value: <span className="text-red-700">{google.missingScopes.map((s) => SCOPE_LABEL[s]?.split(" — ")[0] ?? s).join(", ")} — reconnect and grant all permissions</span> }] : []),
            { label: "Consent given", value: google.consentAt ? formatDate(google.consentAt, true) : "—" },
            { label: "Last Gmail sync", value: google.lastSyncAt ? `${formatDate(google.lastSyncAt, true)}${google.lastSyncCount !== null ? ` · ${google.lastSyncCount} new suggestion(s)` : ""}` : "never" },
            { label: "Next periodic sync", value: google.periodicSyncOptIn ? (google.nextSyncAt ? formatDate(google.nextSyncAt, true) : "at the next scheduler check") : "off (manual sync only)" },
            ...(google.lastSyncError ? [{ label: "Last sync error", value: <span className="text-red-700">{google.lastSyncError}</span> }] : []),
          ]}
        />

        {google.clientOrigin !== "env" && (
          <details className="rounded-md border border-slate-200 p-3" open={!google.clientConfigured}>
            <summary className="cursor-pointer text-sm font-medium">OAuth client {google.clientOrigin === "settings" ? `(saved · secret ${google.clientSecretMasked})` : "(not set)"}</summary>
            <p className="mt-2 text-xs text-slate-600">
              Create an OAuth client (type “Web application”) in Google Cloud Console, enable the Gmail and Calendar APIs, and add this authorised redirect URI:
            </p>
            <div className="mt-1 flex items-center gap-2">
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{google.redirectUri}</code>
              <CopyButton text={google.redirectUri} />
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Field label="Client ID">{(id) => <Input id={id} value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />}</Field>
              <Field label="Client secret" hint={google.clientOrigin === "settings" ? "Leave blank to keep the saved secret." : undefined}>
                {(id) => <Input id={id} type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="new-password" />}
              </Field>
            </div>
            <div className="mt-2 flex gap-2">
              <Button
                variant="primary"
                loading={saving}
                disabled={!clientId.trim() || (!clientSecret && google.clientOrigin !== "settings")}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await api("/api/integrations/google", { method: "PUT", body: { clientId, clientSecret: clientSecret || null } });
                    setClientSecret("");
                    toast("Google client saved");
                    onChanged();
                  } catch (e) {
                    toast(errorMessage(e), "red");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Save client
              </Button>
              {google.clientOrigin === "settings" && (
                <Button variant="ghost" onClick={() => setConfirmRemove(true)}>
                  Remove client credentials
                </Button>
              )}
            </div>
          </details>
        )}
        {google.clientOrigin === "env" && <p className="text-xs text-slate-600">OAuth client comes from GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET. Redirect URI: {google.redirectUri}</p>}

        <div className="flex flex-wrap items-center gap-2">
          {google.clientConfigured && !google.connected && (
            <a href="/api/integrations/google/connect" className="inline-flex items-center rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700">
              Connect Google
            </a>
          )}
          {google.connected && (
            <>
              <Button
                variant="primary"
                loading={syncing}
                onClick={async () => {
                  setSyncing(true);
                  try {
                    const r = await api<{ result: { listed: number; matched: number; created: number } }>("/api/integrations/google/sync", { method: "POST" });
                    toast(`Checked ${r.result.listed} message(s); ${r.result.created} new suggestion(s)`);
                    onChanged();
                  } catch (e) {
                    toast(errorMessage(e), "red");
                    onChanged();
                  } finally {
                    setSyncing(false);
                  }
                }}
              >
                Sync Gmail now
              </Button>
              <a href="/api/integrations/google/connect" className="rounded-md px-2 py-1 text-sm text-slate-700 hover:bg-slate-100">
                Reconnect
              </a>
              <Button variant="danger" onClick={() => setConfirmDisconnect(true)}>
                Disconnect
              </Button>
            </>
          )}
        </div>
        {google.connected && (
          <Checkbox
            label="Periodically sync Gmail while CareerOS is running (every few hours; creates suggestions only)"
            checked={google.periodicSyncOptIn}
            onChange={async (v) => {
              try {
                await api("/api/scheduler", { method: "PATCH", body: { periodicEmailSyncOptIn: v } });
                onChanged();
              } catch (e) {
                toast(errorMessage(e), "red");
              }
            }}
          />
        )}
        <p className="text-xs text-slate-500">
          Gmail sync only creates suggestions for messages that match your saved jobs’ companies. CareerOS never changes a status, creates a calendar event or sends email without your explicit confirmation. Without Google you can still download .ics files for interviews and copy email drafts.
        </p>
      </div>
      <ConfirmDialog
        open={confirmDisconnect}
        onClose={() => setConfirmDisconnect(false)}
        danger
        loading={busy}
        title="Disconnect Google?"
        confirmLabel="Disconnect"
        impact={<p>CareerOS will revoke its access at Google, delete the stored tokens and stop periodic sync. Existing suggestions and created calendar events are kept.</p>}
        onConfirm={async () => {
          setBusy(true);
          try {
            const r = await api<{ revoked: boolean; revokeError: string | null }>("/api/integrations/google", { method: "DELETE" });
            toast(r.revokeError ?? "Google disconnected", r.revokeError ? "neutral" : "green");
            setConfirmDisconnect(false);
            onChanged();
          } catch (e) {
            toast(errorMessage(e), "red");
          } finally {
            setBusy(false);
          }
        }}
      />
      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        danger
        loading={busy}
        title="Remove Google client credentials?"
        confirmLabel="Remove"
        impact={<p>Revokes access (if connected), deletes tokens and removes the stored client ID and secret.</p>}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api("/api/integrations/google?removeClient=1", { method: "DELETE" });
            setClientId("");
            setConfirmRemove(false);
            onChanged();
          } catch (e) {
            toast(errorMessage(e), "red");
          } finally {
            setBusy(false);
          }
        }}
      />
    </Section>
  );
}
