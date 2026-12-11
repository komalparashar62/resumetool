"use client";
import React, { useEffect, useState } from "react";
import { Button, ErrorState, Field, Input, LoadingState, Section, Select, TagInput, Textarea, toast } from "@/components/ui";
import { api, errorMessage, useApi } from "@/lib/client/api";

type Prefs = {
  targetRoles: string[];
  industries: string[];
  countries: string[];
  languages: string[];
  compensationMin: number | null;
  compensationCurrency: string | null;
  compensationNotes: string | null;
  workAuthorisation: { country: string; status: string }[];
  noticePeriod: string | null;
  workModel: string | null;
  relocationPriorities: string | null;
  timezone: string | null;
};

const WORK_MODELS = [
  { value: "", label: "Unknown / not set" },
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "onsite", label: "On-site" },
  { value: "flexible", label: "Flexible" },
  { value: "unknown", label: "Undecided" },
];

/** Career preferences (FR-04). Every field is optional; nothing is inferred (especially nationality or eligibility). */
export function PreferencesForm({ onSaved, compact, submitLabel = "Save preferences" }: { onSaved?: () => void; compact?: boolean; submitLabel?: string }) {
  const { data, error, isLoading, mutate } = useApi<{ preferences: Prefs }>("/api/preferences");
  const [p, setP] = useState<Prefs | null>(null);
  const [comp, setComp] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (data?.preferences) {
      setP(data.preferences);
      setComp(data.preferences.compensationMin == null ? "" : String(data.preferences.compensationMin));
    }
  }, [data]);
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!p) return null;
  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setP((s) => (s ? { ...s, [k]: v } : s));
  const empty = (s: string | null) => (s && s.trim() ? s.trim() : null);
  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const auth = p.workAuthorisation.filter((w) => w.country.trim() && w.status.trim());
      const r = await api<{ preferences: Prefs }>("/api/preferences", {
        method: "PUT",
        body: {
          targetRoles: p.targetRoles,
          industries: p.industries,
          countries: p.countries,
          languages: p.languages,
          compensationMin: comp.trim() === "" ? null : Number(comp),
          compensationCurrency: empty(p.compensationCurrency),
          compensationNotes: empty(p.compensationNotes),
          workAuthorisation: auth,
          noticePeriod: empty(p.noticePeriod),
          workModel: p.workModel || null,
          relocationPriorities: empty(p.relocationPriorities),
          timezone: empty(p.timezone),
        },
      });
      mutate({ preferences: r.preferences }, false);
      toast("Preferences saved");
      onSaved?.();
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Section title={compact ? undefined : "Career preferences"} description={compact ? undefined : "Optional. Leave anything unknown. Work authorisation is self-reported and never inferred from your nationality, name or location."}>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label="Target roles">{(id) => <TagInput id={id} value={p.targetRoles} onChange={(v) => set("targetRoles", v)} placeholder="e.g. Senior Product Manager, Technical PM" />}</Field>
        <Field label="Target countries" hint="Country names or codes, e.g. UK, AE, SG">
          {(id) => <TagInput id={id} value={p.countries} onChange={(v) => set("countries", v)} />}
        </Field>
        <Field label="Industries">{(id) => <TagInput id={id} value={p.industries} onChange={(v) => set("industries", v)} />}</Field>
        <Field label="Languages">{(id) => <TagInput id={id} value={p.languages} onChange={(v) => set("languages", v)} />}</Field>
        {!compact && (
          <>
            <Field label="Minimum compensation (annual)">{(id) => <Input id={id} type="number" min={0} value={comp} onChange={(e) => setComp(e.target.value)} />}</Field>
            <Field label="Currency" hint="3-letter ISO code, e.g. USD, INR, AED">
              {(id) => <Input id={id} maxLength={3} value={p.compensationCurrency ?? ""} onChange={(e) => set("compensationCurrency", e.target.value.toUpperCase())} />}
            </Field>
            <Field label="Compensation notes" className="md:col-span-2">
              {(id) => <Input id={id} value={p.compensationNotes ?? ""} onChange={(e) => set("compensationNotes", e.target.value)} />}
            </Field>
          </>
        )}
        <Field label="Work model">{(id) => <Select id={id} value={p.workModel ?? ""} onChange={(e) => set("workModel", e.target.value || null)} options={WORK_MODELS} />}</Field>
        <Field label="Notice period">{(id) => <Input id={id} value={p.noticePeriod ?? ""} onChange={(e) => set("noticePeriod", e.target.value)} placeholder="e.g. 60 days" />}</Field>
        {!compact && (
          <>
            <Field label="Time zone">{(id) => <Input id={id} value={p.timezone ?? ""} onChange={(e) => set("timezone", e.target.value)} placeholder="e.g. Asia/Dubai" />}</Field>
            <Field label="Relocation priorities" className="md:col-span-2">
              {(id) => <Textarea id={id} value={p.relocationPriorities ?? ""} onChange={(e) => set("relocationPriorities", e.target.value)} />}
            </Field>
          </>
        )}
      </div>
      <fieldset className="mt-4 rounded-md border border-slate-200 p-3">
        <legend className="px-1 text-sm font-medium text-slate-700">Work authorisation (self-reported)</legend>
        <p className="mb-2 text-xs text-slate-500">Add only what you know, e.g. “UK — Needs sponsorship”. Leave empty if unknown.</p>
        <div className="flex flex-col gap-2">
          {p.workAuthorisation.map((w, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <Field label="Country" className="w-40">
                {(id) => <Input id={id} value={w.country} onChange={(e) => set("workAuthorisation", p.workAuthorisation.map((x, j) => (j === i ? { ...x, country: e.target.value } : x)))} />}
              </Field>
              <Field label="Status" className="min-w-[200px] flex-1">
                {(id) => <Input id={id} value={w.status} placeholder="e.g. Citizen, Work permit, Needs sponsorship, Unknown" onChange={(e) => set("workAuthorisation", p.workAuthorisation.map((x, j) => (j === i ? { ...x, status: e.target.value } : x)))} />}
              </Field>
              <Button variant="ghost" onClick={() => set("workAuthorisation", p.workAuthorisation.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </div>
          ))}
          <div>
            <Button onClick={() => set("workAuthorisation", [...p.workAuthorisation, { country: "", status: "" }])}>Add country</Button>
          </div>
        </div>
      </fieldset>
      {err && (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {err}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <Button variant="primary" onClick={save} loading={saving}>
          {submitLabel}
        </Button>
      </div>
    </Section>
  );
}
