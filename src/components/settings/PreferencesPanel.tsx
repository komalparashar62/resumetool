"use client";
import { useEffect, useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Button, Checkbox, ErrorState, Field, Input, LoadingState, Notice, Section, Select, TagInput, toast } from "@/components/ui";

interface Scoring {
  weights: { mandatory: number; preferred: number; unclear: number };
  criticalMultiplier: number;
  thresholds: { strong: number; stretch: number; coverageWarning: number };
}
interface SettingsResponse {
  settings: {
    ai?: { dailyCostLimitUsd?: number; maxTokens?: number; effort?: "low" | "medium" | "high" };
    exportFilenameTemplate?: string;
    defaultPrepDays?: number;
    emailAlertsOptIn?: boolean;
    schedulerOptIn?: boolean;
    periodicEmailSyncOptIn?: boolean;
    sensitiveTerms?: string[];
  };
  scoring: Scoring;
}

const num = (v: string, fallback: number) => (v.trim() === "" || Number.isNaN(Number(v)) ? fallback : Number(v));

export function PreferencesPanel() {
  const { data, error, isLoading, mutate } = useApi<SettingsResponse>("/api/settings");
  const [form, setForm] = useState<SettingsResponse | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (data) setForm(structuredClone(data));
  }, [data]);

  if (isLoading || (!form && !error)) return <LoadingState label="Loading settings…" />;
  if (error || !form) return <ErrorState error={error} onRetry={() => mutate()} />;
  const s = form.settings;
  const sc = form.scoring;
  const set = (fn: (d: SettingsResponse) => void) =>
    setForm((f) => {
      const n = structuredClone(f!);
      fn(n);
      return n;
    });

  const thresholdError = sc.thresholds.stretch > sc.thresholds.strong ? "The stretch threshold must be lower than or equal to the strong threshold." : null;

  async function save() {
    if (thresholdError) return;
    setSaving(true);
    try {
      await api("/api/settings", {
        method: "PATCH",
        body: {
          scoring: sc,
          ai: { dailyCostLimitUsd: s.ai?.dailyCostLimitUsd ?? 20, maxTokens: s.ai?.maxTokens ?? 16000, effort: s.ai?.effort ?? "high" },
          exportFilenameTemplate: s.exportFilenameTemplate ?? "",
          defaultPrepDays: s.defaultPrepDays ?? 7,
          emailAlertsOptIn: !!s.emailAlertsOptIn,
          schedulerOptIn: !!s.schedulerOptIn,
          periodicEmailSyncOptIn: !!s.periodicEmailSyncOptIn,
          sensitiveTerms: s.sensitiveTerms ?? [],
        },
      });
      toast("Settings saved. Existing analyses keep their scores until you re-score them.");
      mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Section title="AI limits" description="CareerOS stops starting new AI tasks once the estimated spend in the last 24 hours reaches this limit.">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Daily cost limit (USD)">
            {(id) => <Input id={id} type="number" min={0} step="0.5" value={s.ai?.dailyCostLimitUsd ?? 20} onChange={(e) => set((d) => void (d.settings.ai = { ...d.settings.ai, dailyCostLimitUsd: num(e.target.value, 20) }))} />}
          </Field>
          <Field label="Max output tokens per task">
            {(id) => <Input id={id} type="number" min={1000} step={1000} value={s.ai?.maxTokens ?? 16000} onChange={(e) => set((d) => void (d.settings.ai = { ...d.settings.ai, maxTokens: num(e.target.value, 16000) }))} />}
          </Field>
          <Field label="Effort" hint="Lower effort is faster and cheaper.">
            {(id) => (
              <Select
                id={id}
                value={s.ai?.effort ?? "high"}
                onChange={(e) => set((d) => void (d.settings.ai = { ...d.settings.ai, effort: e.target.value as "low" | "medium" | "high" }))}
                options={[
                  { value: "low", label: "Low" },
                  { value: "medium", label: "Medium" },
                  { value: "high", label: "High" },
                ]}
              />
            )}
          </Field>
        </div>
      </Section>
      <Section title="Fit scoring" description="Fit score = weighted share of assessed requirements you meet. Mandatory requirements count more. Scores are calculated in code, never by the AI.">
        <div className="grid gap-3 sm:grid-cols-4">
          {(["mandatory", "preferred", "unclear"] as const).map((k) => (
            <Field key={k} label={`Weight: ${k}`}>
              {(id) => <Input id={id} type="number" min={0} max={10} step="0.5" value={sc.weights[k]} onChange={(e) => set((d) => void (d.scoring.weights[k] = num(e.target.value, 1)))} />}
            </Field>
          ))}
          <Field label="Critical multiplier" hint="Extra weight for requirements marked critical.">
            {(id) => <Input id={id} type="number" min={1} max={5} step="0.5" value={sc.criticalMultiplier} onChange={(e) => set((d) => void (d.scoring.criticalMultiplier = num(e.target.value, 1)))} />}
          </Field>
          <Field label="Strong fit at (≥)">
            {(id) => <Input id={id} type="number" min={0} max={100} value={sc.thresholds.strong} onChange={(e) => set((d) => void (d.scoring.thresholds.strong = num(e.target.value, 75)))} />}
          </Field>
          <Field label="Stretch at (≥)" error={thresholdError}>
            {(id) => <Input id={id} type="number" min={0} max={100} value={sc.thresholds.stretch} onChange={(e) => set((d) => void (d.scoring.thresholds.stretch = num(e.target.value, 50)))} />}
          </Field>
          <Field label="Low-coverage warning below (%)">
            {(id) => <Input id={id} type="number" min={0} max={100} value={sc.thresholds.coverageWarning} onChange={(e) => set((d) => void (d.scoring.thresholds.coverageWarning = num(e.target.value, 70)))} />}
          </Field>
        </div>
      </Section>
      <Section title="Documents & preparation">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Export file name template" hint="Placeholders: {name} {company} {role} {locale} {date}. Leave blank for the default.">
            {(id) => <Input id={id} value={s.exportFilenameTemplate ?? ""} placeholder="{name}_{company}_{role}_{locale}" onChange={(e) => set((d) => void (d.settings.exportFilenameTemplate = e.target.value))} />}
          </Field>
          <Field label="Default interview prep window (days)">
            {(id) => <Input id={id} type="number" min={1} max={60} value={s.defaultPrepDays ?? 7} onChange={(e) => set((d) => void (d.settings.defaultPrepDays = num(e.target.value, 7)))} />}
          </Field>
          <Field label="Sensitive terms" hint="Words to flag before sharing (e.g. confidential client or project names). Press Enter to add.">
            {(id) => <TagInput id={id} value={s.sensitiveTerms ?? []} onChange={(v) => set((d) => void (d.settings.sensitiveTerms = v))} />}
          </Field>
        </div>
      </Section>
      <Section title="Background work (opt-in)" description="Nothing runs in the background unless you turn it on here.">
        <div className="flex flex-col gap-2">
          <Checkbox label="Run saved job searches on their schedule while CareerOS is open" checked={!!s.schedulerOptIn} onChange={(v) => set((d) => void (d.settings.schedulerOptIn = v))} />
          <Checkbox label="Email me digests and reminders (needs SMTP in Integrations)" checked={!!s.emailAlertsOptIn} onChange={(v) => set((d) => void (d.settings.emailAlertsOptIn = v))} />
          <Checkbox label="Periodically scan connected email for application updates (suggestions only; you confirm every change)" checked={!!s.periodicEmailSyncOptIn} onChange={(v) => set((d) => void (d.settings.periodicEmailSyncOptIn = v))} />
        </div>
      </Section>
      {thresholdError && <Notice tone="red">{thresholdError}</Notice>}
      <div>
        <Button variant="primary" loading={saving} disabled={!!thresholdError} onClick={save}>
          Save settings
        </Button>
      </div>
    </div>
  );
}
