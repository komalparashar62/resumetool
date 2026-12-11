"use client";
import { useEffect, useMemo, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, CopyButton, Dialog, ErrorState, Field, Input, LoadingState, Select, StaleBadge, Textarea, formatDate, toast } from "@/components/ui";
import { OUTREACH_TYPE_LABEL, SENT_CHANNELS, checkDraft, trimToLimit, type OutreachType } from "@/lib/outreach/checks";
import { EvidenceChips } from "./common";

interface Detail {
  draft: any;
  job: { id: string; title: string; companyName: string | null } | null;
  history: any[];
  evidence: { id: string; claim: string; status: string }[];
  events: any[];
  variantChecks: any[];
}

const CHANNEL_LABEL: Record<string, string> = { email: "Email", linkedin: "LinkedIn", company_site: "Company site", referral: "Referral", phone: "Phone", in_person: "In person", other: "Other" };

/** Draft detail: variants, editor with live deterministic checks, revisions, copy/export, manual "record as sent". */
export function DraftEditor({ draftId, onSelect, onChanged, onDeleted }: { draftId: string; onSelect: (id: string) => void; onChanged: () => void; onDeleted: () => void }) {
  const { data, error, isLoading, mutate } = useApi<Detail>(`/api/outreach/${draftId}`);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [sentOpen, setSentOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [channel, setChannel] = useState<string>("email");
  const [sentDate, setSentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data?.draft) setText(data.draft.content);
  }, [data?.draft?.id]);

  const live = useMemo(() => checkDraft(text, { company: data?.job?.companyName, title: data?.job?.title, charLimit: data?.draft?.charLimit }), [text, data]);
  if (isLoading) return <LoadingState label="Loading draft…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const d = data.draft;
  const dirty = text !== d.content;

  const saveRevision = async () => {
    setSaving(true);
    try {
      const r = await api<Detail>(`/api/outreach/${d.id}/revisions`, { body: { content: text } });
      toast(`Saved as version ${r.draft.version}`);
      onChanged();
      onSelect(r.draft.id);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setSaving(false);
    }
  };
  const recordSent = async () => {
    setBusy(true);
    try {
      await api(`/api/outreach/${d.id}/sent`, { body: { channel, sentAt: sentDate ? new Date(`${sentDate}T12:00:00`).toISOString() : null, note: note || null } });
      toast("Recorded as sent");
      setSentOpen(false);
      mutate();
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api(`/api/outreach/${d.id}`, { method: "DELETE" });
      toast("Draft and its revisions deleted");
      setDelOpen(false);
      onDeleted();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold text-slate-900">{OUTREACH_TYPE_LABEL[d.type as OutreachType] ?? d.type}</h3>
        <Badge>Version {d.version}</Badge>
        <Badge tone={d.status === "sent" ? "green" : "neutral"}>{d.status === "sent" ? `Sent ${formatDate(d.sentAt)} via ${CHANNEL_LABEL[d.sentChannel] ?? d.sentChannel}` : "Draft — not sent"}</Badge>
        <StaleBadge stale={d.stale} />
        {d.model && <Badge tone="violet">{d.model === "test-fixture" ? "TEST FIXTURE — not real AI output" : `AI: ${d.model}`}</Badge>}
        {!d.model && <Badge>Written manually</Badge>}
      </div>
      {data.job && (
        <p className="text-sm text-slate-600">
          For {data.job.title}
          {data.job.companyName ? ` at ${data.job.companyName}` : ""}
          {d.recipient?.name || d.recipient?.role ? ` · to ${[d.recipient?.name, d.recipient?.role].filter(Boolean).join(", ")}` : ""}
          {d.tone ? ` · tone: ${d.tone}` : ""}
        </p>
      )}

      {d.variants.length > 1 && (
        <section aria-label="Generated variants" className="space-y-2">
          <h4 className="text-sm font-semibold text-slate-800">Generated variants</h4>
          <div className="grid gap-2 lg:grid-cols-2">
            {d.variants.map((v: any, i: number) => {
              const vc = data.variantChecks.find((c) => c.id === v.id);
              return (
                <div key={v.id} className="rounded-md border border-slate-200 p-3 text-sm">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="font-medium">Variant {i + 1}</span>
                    <span className="flex gap-1">
                      <CopyButton text={v.content} />
                      <Button variant="ghost" onClick={() => setText(v.content)}>
                        Use in editor
                      </Button>
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-slate-800">{v.content}</p>
                  <p className="mt-1 text-xs text-slate-500">{vc ? `${vc.charLimit.length} characters${vc.charLimit.limit ? ` / ${vc.charLimit.limit}` : ""}` : ""}</p>
                  <div className="mt-1">
                    <EvidenceChips ids={v.evidenceIds} evidence={data.evidence} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <Field label="Editor" hint="Edits are saved as a new version; earlier versions are kept.">
        {(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} className="min-h-[220px] font-[inherit]" />}
      </Field>

      <ul className="space-y-1 text-sm" aria-label="Draft checks">
        {live.checks.map((c) => (
          <li key={c.id} className={c.ok ? "text-green-800" : "text-amber-800"}>
            <span aria-hidden>{c.ok ? "✓ " : "! "}</span>
            {c.label}
            {c.detail ? ` — ${c.detail}` : ""}
          </li>
        ))}
      </ul>
      {(d.missingInfo.length > 0 || live.placeholders.length > 0) && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Information only you can add (left blank on purpose)</p>
          <ul className="mt-1 list-disc pl-5">
            {[...new Set([...d.missingInfo, ...live.placeholders])].map((m: string) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <p className="mb-1 text-sm font-medium text-slate-700">Evidence used</p>
        <EvidenceChips ids={d.evidenceIds} evidence={data.evidence} />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={saveRevision} loading={saving} disabled={!dirty || !text.trim()}>
          Save as new version
        </Button>
        {dirty && (
          <Button variant="ghost" onClick={() => setText(d.content)}>
            Discard edits
          </Button>
        )}
        {!live.charLimit.withinLimit && live.charLimit.limit && (
          <Button onClick={() => setText(trimToLimit(text, live.charLimit.limit!))}>Trim to {live.charLimit.limit} characters</Button>
        )}
        <CopyButton text={text} label="Copy text" />
        <a className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50" href={`/api/outreach/${d.id}/export?format=txt`} download>
          Download .txt
        </a>
        <a className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50" href={`/api/outreach/${d.id}/export?format=md`} download>
          Download .md
        </a>
        {d.status !== "sent" && <Button onClick={() => setSentOpen(true)}>Record as sent…</Button>}
        <Button variant="ghost" onClick={() => setDelOpen(true)}>
          Delete
        </Button>
      </div>
      {dirty && <p className="text-xs text-slate-500">Downloads use saved version {d.version}. Save a new version to include your edits.</p>}

      <section aria-label="Version history">
        <h4 className="mb-1 text-sm font-semibold text-slate-800">Version history</h4>
        <ol className="space-y-1 text-sm">
          {data.history.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-2">
              <button type="button" className={h.id === d.id ? "font-semibold text-indigo-700" : "text-slate-700 underline"} onClick={() => onSelect(h.id)} aria-current={h.id === d.id ? "true" : undefined}>
                Version {h.version}
              </button>
              <span className="text-slate-500">{formatDate(h.createdAt, true)}</span>
              {h.status === "sent" && <Badge tone="green">Sent</Badge>}
            </li>
          ))}
        </ol>
      </section>
      {data.events.length > 0 && (
        <section aria-label="Outreach timeline">
          <h4 className="mb-1 text-sm font-semibold text-slate-800">Timeline</h4>
          <ul className="space-y-1 text-sm text-slate-700">
            {data.events.map((e) => (
              <li key={e.id}>
                {formatDate(e.occurredAt)} — sent version {e.payload?.version} via {CHANNEL_LABEL[e.payload?.channel] ?? e.payload?.channel} (recorded manually){e.reason ? ` · ${e.reason}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Dialog
        open={sentOpen}
        onClose={() => setSentOpen(false)}
        title="Record as sent"
        footer={
          <>
            <Button onClick={() => setSentOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={recordSent} loading={busy}>
              Record
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-700">CareerOS never sends messages. Record version {d.version} only after you have sent it yourself. {d.jobId ? "This adds an event to the job's application timeline." : ""}</p>
          <Field label="Channel">{(id) => <Select id={id} value={channel} onChange={(e) => setChannel(e.target.value)} options={SENT_CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] }))} />}</Field>
          <Field label="Date sent">{(id) => <Input id={id} type="date" value={sentDate} onChange={(e) => setSentDate(e.target.value)} />}</Field>
          <Field label="Note (optional)">{(id) => <Input id={id} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
        </div>
      </Dialog>
      <ConfirmDialog open={delOpen} onClose={() => setDelOpen(false)} onConfirm={remove} loading={busy} danger title="Delete draft" confirmLabel="Delete" impact={`This deletes all ${data.history.length} version(s) of this draft. Recorded timeline events stay on the application.`} />
    </div>
  );
}
