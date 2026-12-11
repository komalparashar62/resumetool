"use client";
import React, { useEffect, useState } from "react";
import { Badge, Button, ErrorState, Field, Input, KeyValue, LoadingState, Notice, Section, Textarea, toast } from "@/components/ui";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { TYPE_LABELS, type ProfileType } from "./fields";

function formatMonths(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  return [y ? `${y} yr${y === 1 ? "" : "s"}` : null, m || !y ? `${m} mo${m === 1 ? "" : "s"}` : null].filter(Boolean).join(" ");
}

export function PersonalForm({ personal, onSaved }: { personal: any; onSaved: () => void }) {
  const [v, setV] = useState<any>(personal);
  const [links, setLinks] = useState<{ label: string; url: string }[]>(personal.links ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setV(personal);
    setLinks(personal.links ?? []);
  }, [personal]);
  const set = (k: string, val: string) => setV((s: any) => ({ ...s, [k]: val }));
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api("/api/profile", {
        method: "PATCH",
        body: { fullName: v.fullName ?? null, headline: v.headline ?? null, email: v.email ?? null, phone: v.phone ?? null, city: v.city ?? null, country: v.country ?? null, summary: v.summary ?? null, links: links.filter((l) => l.label.trim() && l.url.trim()) },
      });
      toast("Personal details saved");
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const text = (k: string, label: string, type = "text") => <Field label={label}>{(id) => <Input id={id} type={type} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} />}</Field>;
  return (
    <Section title="Personal details" description="Used only to assemble your resume header; never sent to web search.">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {text("fullName", "Full name")}
        {text("headline", "Headline")}
        {text("email", "Email", "email")}
        {text("phone", "Phone", "tel")}
        {text("city", "City")}
        {text("country", "Country")}
        <Field label="Summary" className="md:col-span-2">
          {(id) => <Textarea id={id} value={v.summary ?? ""} onChange={(e) => set("summary", e.target.value)} />}
        </Field>
      </div>
      <fieldset className="mt-3 rounded-md border border-slate-200 p-3">
        <legend className="px-1 text-sm font-medium text-slate-700">Preferred contact links</legend>
        <div className="flex flex-col gap-2">
          {links.map((l, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <Field label="Label" className="w-40">
                {(id) => <Input id={id} value={l.label} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="LinkedIn" />}
              </Field>
              <Field label="URL" className="min-w-[240px] flex-1">
                {(id) => <Input id={id} type="url" value={l.url} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} placeholder="https://" />}
              </Field>
              <Button variant="ghost" onClick={() => setLinks(links.filter((_, j) => j !== i))}>
                Remove
              </Button>
            </div>
          ))}
          <div>
            <Button onClick={() => setLinks([...links, { label: "", url: "" }])}>Add link</Button>
          </div>
        </div>
      </fieldset>
      {error && (
        <p className="mt-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="mt-3 flex justify-end">
        <Button variant="primary" onClick={save} loading={saving}>
          Save personal details
        </Button>
      </div>
    </Section>
  );
}

export function OverviewPanel({ goTo }: { goTo: (tab: string) => void }) {
  const { data, error, isLoading, mutate } = useApi<any>("/api/profile");
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const exp = data.experience;
  const pendingTypes = Object.entries(data.pending.byType as Record<string, number>).filter(([, n]) => n > 0);
  return (
    <div className="flex flex-col gap-4">
      {data.pending.count > 0 && (
        <Notice tone="amber" title={`${data.pending.count} item(s) awaiting your approval`}>
          {pendingTypes.map(([t, n]) => `${n} ${TYPE_LABELS[t as ProfileType]?.many.toLowerCase() ?? t}`).join(", ")}. Drafts are never used in resumes or applications.{" "}
          <button type="button" className="font-medium underline" onClick={() => goTo("import")}>
            Review now
          </button>
        </Notice>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Section title="Profile completeness">
          <p className="text-2xl font-semibold text-slate-900">{data.completeness.percent}%</p>
          <p className="text-xs text-slate-500">Six checks: personal details, approved experience, approved evidence, skills, education, preferences.</p>
          {data.completeness.missing.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-sm text-slate-700">
              {data.completeness.missing.map((m: string) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Total experience">
          <KeyValue
            items={[
              { label: "Approved roles", value: exp.approved.roles ? `${formatMonths(exp.approved.months)} (${exp.approved.roles} role${exp.approved.roles === 1 ? "" : "s"})` : "No approved roles yet" },
              { label: "Including drafts", value: `${formatMonths(exp.includingDrafts.months)} (${exp.includingDrafts.roles} role${exp.includingDrafts.roles === 1 ? "" : "s"})` },
            ]}
          />
          <p className="mt-2 text-xs text-slate-500">Overlapping and concurrent roles are counted once.</p>
          {exp.includingDrafts.excludedRecords.length > 0 && (
            <p className="mt-1 text-xs text-amber-800">
              Excluded for missing dates: {exp.includingDrafts.excludedRecords.map((r: any) => `${r.title} — ${r.employer}`).join("; ")}.{" "}
              <button type="button" className="underline" onClick={() => goTo("experience")}>
                Add dates
              </button>
            </p>
          )}
        </Section>
        <Section title="Your data">
          <ul className="text-sm text-slate-700">
            {Object.entries(data.counts as Record<string, number>).map(([t, n]) => (
              <li key={t} className="flex justify-between">
                <span>{TYPE_LABELS[t as ProfileType]?.many ?? t}</span>
                <Badge>{n}</Badge>
              </li>
            ))}
          </ul>
          <a className="mt-3 inline-flex rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50" href="/api/profile/export" download>
            Export profile (JSON)
          </a>
        </Section>
      </div>
      <PersonalForm personal={data.personal} onSaved={() => mutate()} />
    </div>
  );
}
