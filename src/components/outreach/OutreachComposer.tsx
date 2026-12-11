"use client";
import { useEffect, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Button, Checkbox, Field, Input, Section, Select, Textarea, toast } from "@/components/ui";
import { DEFAULT_CHAR_LIMIT, OUTREACH_TONES, OUTREACH_TYPES, OUTREACH_TYPE_LABEL, type OutreachType } from "@/lib/outreach/checks";
import { ActionError, ProviderNotice, WarningList, jobLabel, type EvidenceOption, type JobOption } from "./common";

interface ContactsData {
  contacts: { id: string; name: string; role: string | null; origin: string; sourceUrl: string | null }[];
  searchLinks: { label: string; url: string; description: string }[];
}

/**
 * Compose a draft: AI variants (outreach_draft) from approved evidence, or a manual draft from your own text.
 * `jobs` enables a job selector (studio page); otherwise `jobId` is fixed (job workspace).
 */
export function OutreachComposer({ jobId: fixedJobId, jobs, evidence, aiConfigured, onCreated }: { jobId?: string; jobs?: JobOption[]; evidence: EvidenceOption[]; aiConfigured: boolean; onCreated: (id: string) => void }) {
  const [jobId, setJobId] = useState(fixedJobId ?? jobs?.[0]?.id ?? "");
  const [type, setType] = useState<OutreachType>("cover_letter");
  const [tone, setTone] = useState("professional");
  const [charLimit, setCharLimit] = useState<string>("");
  const [contactId, setContactId] = useState("");
  const [recName, setRecName] = useState("");
  const [recRole, setRecRole] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [userDraft, setUserDraft] = useState("");
  const [variantCount, setVariantCount] = useState("2");
  const [busy, setBusy] = useState<"ai" | "manual" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const contacts = useApi<ContactsData>(jobId ? `/api/outreach/contacts?jobId=${jobId}` : null);

  useEffect(() => {
    setCharLimit(DEFAULT_CHAR_LIMIT[type] ? String(DEFAULT_CHAR_LIMIT[type]) : "");
  }, [type]);
  useEffect(() => setContactId(""), [jobId]);

  const recipient = contactId ? null : recName || recRole ? { name: recName || null, role: recRole || null } : null;
  const limit = charLimit ? Number(charLimit) : null;

  const generate = async () => {
    setBusy("ai");
    setError(null);
    setWarnings([]);
    try {
      const r = await api<any>("/api/outreach/generate", { body: { jobId, type, tone, charLimit: limit, recipient, contactId: contactId || null, userDraft: userDraft || null, evidenceIds: selected.length ? selected : null, variantCount: Number(variantCount) } });
      setWarnings(r.warnings ?? []);
      toast(`${r.draft.variants.length} variants drafted — review before using`);
      onCreated(r.draft.id);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };
  const saveManual = async () => {
    setBusy("manual");
    setError(null);
    try {
      const r = await api<any>("/api/outreach", { body: { jobId: jobId || null, type, tone, charLimit: limit, recipient, contactId: contactId || null, content: userDraft, evidenceIds: selected.length ? selected : null } });
      toast("Manual draft saved");
      onCreated(r.draft.id);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section title="New draft" description="Drafts use only approved evidence. Salary, work authorisation and notice period are always left as placeholders for you to fill in.">
      <div className="space-y-3">
        <ProviderNotice configured={aiConfigured} manual="Write your draft in the 'Your draft' box and save it as a manual draft. Checks for length, company/role and placeholders still run." />
        {jobs && (
          <Field label="Job">
            {(id) => <Select id={id} value={jobId} onChange={(e) => setJobId(e.target.value)} options={[{ value: "", label: jobs.length ? "No job (manual drafts only)" : "No saved jobs" }, ...jobs.map((j) => ({ value: j.id, label: jobLabel(j) }))]} />}
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Draft type">{(id) => <Select id={id} value={type} onChange={(e) => setType(e.target.value as OutreachType)} options={OUTREACH_TYPES.map((t) => ({ value: t, label: OUTREACH_TYPE_LABEL[t] }))} />}</Field>
          <Field label="Tone">{(id) => <Select id={id} value={tone} onChange={(e) => setTone(e.target.value)} options={OUTREACH_TONES.map((t) => ({ value: t, label: t[0].toUpperCase() + t.slice(1) }))} />}</Field>
          <Field label="Character limit" hint="Leave empty for no limit.">
            {(id) => <Input id={id} type="number" min={0} value={charLimit} onChange={(e) => setCharLimit(e.target.value)} />}
          </Field>
          <Field label="Variants">{(id) => <Select id={id} value={variantCount} onChange={(e) => setVariantCount(e.target.value)} options={[{ value: "2", label: "2 variants" }, { value: "3", label: "3 variants" }]} />}</Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">Recipient (optional)</legend>
          {!!contacts.data?.contacts.length && (
            <Field label="Saved contact">
              {(id) => <Select id={id} value={contactId} onChange={(e) => setContactId(e.target.value)} options={[{ value: "", label: "Type a name/role instead" }, ...contacts.data!.contacts.map((c) => ({ value: c.id, label: `${c.name}${c.role ? ` — ${c.role}` : ""}` }))]} />}
            </Field>
          )}
          {!contactId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name">{(id) => <Input id={id} value={recName} onChange={(e) => setRecName(e.target.value)} placeholder="Leave blank for a neutral greeting" />}</Field>
              <Field label="Role">{(id) => <Input id={id} value={recRole} onChange={(e) => setRecRole(e.target.value)} placeholder="e.g. Recruiter" />}</Field>
            </div>
          )}
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium text-slate-700">Approved evidence to draw on</legend>
          <p className="mb-1 text-xs text-slate-500">{selected.length ? `${selected.length} selected` : "None selected — all approved evidence may be used."}</p>
          {evidence.length ? (
            <div className="max-h-44 space-y-1 overflow-y-auto rounded-md border border-slate-200 p-2">
              {evidence.map((e) => (
                <Checkbox key={e.id} label={e.claim} checked={selected.includes(e.id)} onChange={(v) => setSelected((s) => (v ? [...s, e.id] : s.filter((x) => x !== e.id)))} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-600">No approved evidence yet. Approve evidence in your Career profile so drafts can cite it.</p>
          )}
        </fieldset>
        <Field label="Your draft (optional)" hint="Used as a starting point for AI variants, or saved as-is as a manual draft.">
          {(id) => <Textarea id={id} value={userDraft} onChange={(e) => setUserDraft(e.target.value)} className="min-h-[120px]" />}
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={generate} loading={busy === "ai"} disabled={!aiConfigured || !jobId || !!busy} title={!jobId ? "Select a job to generate" : undefined}>
            Generate variants
          </Button>
          <Button onClick={saveManual} loading={busy === "manual"} disabled={!userDraft.trim() || !!busy}>
            Save as manual draft
          </Button>
        </div>
        <ActionError error={error} onRetry={generate} manual="You can still write the text yourself and use 'Save as manual draft'." />
        <WarningList title="Automatic corrections" items={warnings} />
      </div>
    </Section>
  );
}

/** Saved contacts plus search links the user opens themselves. */
export function ContactSuggestions({ jobId }: { jobId: string }) {
  const { data, error, isLoading, mutate } = useApi<ContactsData>(`/api/outreach/contacts?jobId=${jobId}`);
  return (
    <Section title="Find people to contact" description="Searches you open yourself. CareerOS never looks people up, invents contacts or sends messages.">
      {isLoading && <p className="text-sm text-slate-600">Loading…</p>}
      {!!error && <ActionError error={error} onRetry={() => mutate()} />}
      {data && (
        <div className="space-y-3 text-sm">
          {data.contacts.length > 0 && (
            <div>
              <p className="font-medium text-slate-800">Your saved contacts for this job/company</p>
              <ul className="mt-1 space-y-1">
                {data.contacts.map((c) => (
                  <li key={c.id}>
                    {c.name}
                    {c.role ? ` — ${c.role}` : ""} <span className="text-xs text-slate-500">({c.origin === "sourced" ? "sourced" : "added by you"})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.searchLinks.length ? (
            <ul className="space-y-2">
              {data.searchLinks.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-700 underline">
                    {l.label}
                  </a>
                  <span className="ml-1 text-xs text-slate-500">(search — opens in a new tab)</span>
                  <p className="text-xs text-slate-600">{l.description}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-slate-600">Add the company name to this job to get search links.</p>
          )}
        </div>
      )}
    </Section>
  );
}
