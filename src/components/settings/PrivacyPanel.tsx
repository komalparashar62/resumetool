"use client";
import { useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Button, Dialog, ErrorState, Field, Input, LoadingState, Notice, Section, toast } from "@/components/ui";

export function PrivacyPanel({ email }: { email: string }) {
  const { data, error, isLoading, mutate } = useApi<{ footprint: Record<string, number> }>("/api/privacy/account");
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  async function del() {
    setBusy(true);
    try {
      await api("/api/privacy/account", { method: "DELETE", body: { confirmEmail: typed } });
      // Full reload: the session no longer exists, so all client state must be discarded.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/setup";
    } catch (e) {
      toast(errorMessage(e), "red");
      setBusy(false);
    }
  }

  const total = data ? Object.values(data.footprint).reduce((a, b) => a + b, 0) : 0;
  return (
    <div className="flex flex-col gap-4">
      <Section title="Where your data lives">
        <p className="text-sm text-slate-700">
          Everything is stored on this computer in the CareerOS data folder (a SQLite database plus uploaded and exported files). Text is sent to an AI or search provider only when you run
          a task that needs it, and only to providers you connected with consent. Personal identifiers are never sent to web search.
        </p>
      </Section>
      <Section title="Export your data" description="Download a JSON file with all your records (passwords and API keys are excluded). Uploaded files stay in the data folder; back that folder up too.">
        <a className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50" href="/api/privacy/export" download>
          Download JSON export
        </a>
      </Section>
      <Section title="Delete account" description="Permanently deletes your account, every record and every file CareerOS stored for you.">
        {isLoading ? (
          <LoadingState label="Counting your records…" />
        ) : error ? (
          <ErrorState error={error} onRetry={() => mutate()} />
        ) : (
          <>
            <p className="text-sm text-slate-700">This will delete {total.toLocaleString()} records{data && Object.keys(data.footprint).length ? ":" : "."}</p>
            {data && Object.keys(data.footprint).length > 0 && (
              <ul className="mt-1 grid grid-cols-2 gap-x-4 text-xs text-slate-600 sm:grid-cols-4">
                {Object.entries(data.footprint).map(([k, v]) => (
                  <li key={k}>
                    {k.replaceAll("_", " ")}: {v}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3">
              <Button variant="danger" onClick={() => setOpen(true)}>
                Delete my account…
              </Button>
            </div>
          </>
        )}
      </Section>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Delete account permanently?"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={busy} disabled={typed.trim().toLowerCase() !== email.toLowerCase()} onClick={del}>
              Delete everything
            </Button>
          </>
        }
      >
        <Notice tone="red" title="This cannot be undone">
          All profiles, evidence, jobs, resumes, research, interviews, tracker history and files are removed from this computer. Download an export first if you may need it. Data that
          providers received while running tasks is governed by their retention policies.
        </Notice>
        <div className="mt-3">
          <Field label={`Type your email (${email}) to confirm`}>{(id) => <Input id={id} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />}</Field>
        </div>
      </Dialog>
    </div>
  );
}
