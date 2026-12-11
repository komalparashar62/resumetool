"use client";
import { useEffect, useState } from "react";
import type { LocaleRuleSet } from "@/lib/db/schema";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, ErrorState, Field, Input, LoadingState, Notice, Select, Table, Textarea, cx, formatDate, toast } from "@/components/ui";

interface RuleRow {
  id: string;
  userId: string | null;
  code: string;
  name: string;
  version: number;
  rules: LocaleRuleSet;
  sources: { title: string; url: string; reviewedAt: string | null }[];
  verificationStatus: string;
  reviewedAt: string | null;
  isActive: boolean;
  createdAt: string;
}
interface LocaleEntry {
  code: string;
  effective: RuleRow;
  isUserVersion: boolean;
  history: RuleRow[];
  verification: string;
}

const SECTION_KEYS = ["summary", "skills", "experience", "projects", "education", "certifications"];
const PERSONAL_KEYS = [
  ["dateOfBirth", "Date of birth"],
  ["maritalStatus", "Marital status"],
  ["nationality", "Nationality"],
  ["fullAddress", "Full home address"],
] as const;

function verificationTone(s: string) {
  return s === "verified" ? "green" : s === "user_reviewed" ? "blue" : "amber";
}
function verificationText(s: string) {
  return s === "verified" ? "Verified" : s === "user_reviewed" ? "Reviewed by you" : "Unverified initial assumption";
}

/** Versioned country resume profiles. Editing saves a new user-owned version; system defaults are never changed. */
export function LocaleRulesEditor() {
  const { data, error, isLoading, mutate } = useApi<{ locales: LocaleEntry[] }>("/api/locale-rules");
  const [code, setCode] = useState("US");
  const [form, setForm] = useState<{ name: string; rules: LocaleRuleSet; sources: RuleRow["sources"]; notesText: string } | null>(null);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [reviewDate, setReviewDate] = useState(new Date().toISOString().slice(0, 10));
  const [warnings, setWarnings] = useState<string[]>([]);
  const entry = data?.locales.find((l) => l.code === code);

  useEffect(() => {
    if (entry) {
      setForm({ name: entry.effective.name, rules: structuredClone(entry.effective.rules), sources: structuredClone(entry.effective.sources), notesText: entry.effective.rules.notes.join("\n") });
      setAck(false);
      setWarnings([]);
    }
  }, [entry?.effective.id]);

  if (isLoading) return <LoadingState label="Loading country profiles…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data || !entry || !form) return null;

  const set = (fn: (r: LocaleRuleSet) => void) => {
    const rules = structuredClone(form.rules);
    fn(rules);
    setForm({ ...form, rules });
  };
  const overrides = [form.rules.photo !== "omit" ? "photo" : null, ...PERSONAL_KEYS.filter(([k]) => form.rules.personalData[k] !== "omit").map(([, l]) => l)].filter(Boolean) as string[];
  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast(ok);
      await mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const save = () =>
    act(
      "save",
      async () => {
        const r = await api<{ warnings: string[] }>("/api/locale-rules", {
          body: { code, name: form.name, rules: { ...form.rules, notes: form.notesText.split("\n").map((s) => s.trim()).filter(Boolean) }, sources: form.sources.filter((s) => s.title.trim() && s.url.trim()), acknowledgePersonalDataOverride: ack },
        });
        setWarnings(r.warnings);
      },
      "Saved as a new version",
    );

  return (
    <div className="space-y-4">
      <Notice tone="amber" title="Initial assumptions, not verified rules">
        Country profiles start as unverified assumptions. Check them against current authoritative guidance (and the employer&apos;s own instructions, which take priority where safe) and mark them reviewed. Edits create a new version; resumes keep the exact rule version they used.
      </Notice>
      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Country profiles">
          <ul className="space-y-1">
            {data.locales.map((l) => (
              <li key={l.code}>
                <button type="button" onClick={() => setCode(l.code)} aria-current={l.code === code ? "true" : undefined} className={cx("w-full rounded px-2 py-1.5 text-left text-sm", l.code === code ? "bg-indigo-50 font-medium text-indigo-800" : "hover:bg-slate-50")}>
                  {l.code} — {l.effective.name}
                  <span className="block text-xs text-slate-500">
                    v{l.effective.version} · {l.isUserVersion ? "your version" : "system default"} · {verificationText(l.effective.verificationStatus)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold">
              {entry.code} — {entry.effective.name}
            </h3>
            <Badge>v{entry.effective.version}</Badge>
            <Badge tone={verificationTone(entry.effective.verificationStatus)}>{verificationText(entry.effective.verificationStatus)}</Badge>
            {entry.effective.reviewedAt && <span className="text-xs text-slate-600">Reviewed {formatDate(entry.effective.reviewedAt)}</span>}
            <Badge tone="neutral">{entry.isUserVersion ? "Your version" : "System default"}</Badge>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Review date">{(id) => <Input id={id} type="date" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} />}</Field>
            <Button onClick={() => act("review", () => api(`/api/locale-rules/${entry.effective.id}/review`, { body: { reviewedAt: reviewDate } }), "Marked as reviewed by you")} loading={busy === "review"}>
              Mark reviewed by me
            </Button>
            {entry.isUserVersion && (
              <Button variant="ghost" onClick={() => act("revert", () => api("/api/locale-rules/revert", { body: { code } }), "Reverted to the system default")} loading={busy === "revert"}>
                Revert to system default
              </Button>
            )}
          </div>

          <fieldset className="grid gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-2">
            <legend className="px-1 text-sm font-medium">Format</legend>
            <Field label="Profile name">{(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            <Field label="Page size">
              {(id) => (
                <Select id={id} value={form.rules.pageSize} onChange={(e) => set((r) => void (r.pageSize = e.target.value as "A4" | "LETTER"))} options={[{ value: "A4", label: "A4" }, { value: "LETTER", label: "US Letter" }]} />
              )}
            </Field>
            <Field label="Preferred length — minimum pages">{(id) => <Input id={id} type="number" min={1} max={5} value={form.rules.lengthPages.min} onChange={(e) => set((r) => void (r.lengthPages.min = Number(e.target.value) || 1))} />}</Field>
            <Field label="Preferred length — maximum pages">{(id) => <Input id={id} type="number" min={1} max={6} value={form.rules.lengthPages.max} onChange={(e) => set((r) => void (r.lengthPages.max = Number(e.target.value) || 1))} />}</Field>
            <Field label="Spelling">
              {(id) => (
                <Select
                  id={id}
                  value={form.rules.spelling}
                  onChange={(e) => set((r) => void (r.spelling = e.target.value as LocaleRuleSet["spelling"]))}
                  options={["en-US", "en-GB", "en-CA", "en-AU", "en-IN", "other"].map((s) => ({ value: s, label: s === "other" ? "Follow source text" : s }))}
                />
              )}
            </Field>
            <Field label="Date format">
              {(id) => (
                <Select
                  id={id}
                  value={form.rules.dateFormat}
                  onChange={(e) => set((r) => void (r.dateFormat = e.target.value))}
                  options={[...new Set(["MMM YYYY", "MM/YYYY", "YYYY-MM", "MM.YYYY", form.rules.dateFormat])].map((s) => ({ value: s, label: s }))}
                />
              )}
            </Field>
            <Field label="Contact conventions" className="sm:col-span-2">
              {(id) => <Textarea id={id} value={form.rules.contactConventions} onChange={(e) => set((r) => void (r.contactConventions = e.target.value))} />}
            </Field>
          </fieldset>

          <fieldset className="grid gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-3">
            <legend className="px-1 text-sm font-medium">Standard section headings</legend>
            {SECTION_KEYS.map((k) => (
              <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
                {(id) => <Input id={id} value={form.rules.sectionLabels[k] ?? ""} onChange={(e) => set((r) => void (r.sectionLabels[k] = e.target.value))} />}
              </Field>
            ))}
          </fieldset>

          <fieldset className="space-y-3 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">Photo and personal data (ATS default: omit)</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Photo">
                {(id) => <Select id={id} value={form.rules.photo} onChange={(e) => set((r) => void (r.photo = e.target.value as LocaleRuleSet["photo"]))} options={[{ value: "omit", label: "Omit" }, { value: "optional", label: "Optional (override)" }, { value: "common", label: "Common (override)" }]} />}
              </Field>
              {PERSONAL_KEYS.map(([k, label]) => (
                <Field key={k} label={label}>
                  {(id) => <Select id={id} value={form.rules.personalData[k]} onChange={(e) => set((r) => void (r.personalData[k] = e.target.value as "omit" | "optional"))} options={[{ value: "omit", label: "Omit" }, { value: "optional", label: "Optional (override)" }]} />}
                </Field>
              ))}
            </div>
            {overrides.length > 0 && (
              <Notice tone="red" title="Deliberate personal-data override">
                <p>You are allowing: {overrides.join(", ")}. Only do this for a lawful, relevant employer requirement. The ATS template never adds personal data you have not entered, and CareerOS does not store a photo, date of birth or ID numbers for resumes.</p>
                <div className="mt-2">
                  <Checkbox label="I confirm this override is deliberate and lawfully required by the employer" checked={ack} onChange={setAck} />
                </div>
              </Notice>
            )}
          </fieldset>

          <fieldset className="space-y-3 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">Notes and sources</legend>
            <Field label="Notes (one per line)">{(id) => <Textarea id={id} value={form.notesText} onChange={(e) => setForm({ ...form, notesText: e.target.value })} />}</Field>
            {form.sources.map((s, i) => (
              <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_160px_auto]">
                <Field label="Source title">{(id) => <Input id={id} value={s.title} onChange={(e) => setForm({ ...form, sources: form.sources.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />}</Field>
                <Field label="URL">{(id) => <Input id={id} type="url" value={s.url} onChange={(e) => setForm({ ...form, sources: form.sources.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) })} />}</Field>
                <Field label="Reviewed on">{(id) => <Input id={id} type="date" value={s.reviewedAt ?? ""} onChange={(e) => setForm({ ...form, sources: form.sources.map((x, j) => (j === i ? { ...x, reviewedAt: e.target.value || null } : x)) })} />}</Field>
                <Button variant="ghost" onClick={() => setForm({ ...form, sources: form.sources.filter((_, j) => j !== i) })}>
                  Remove
                </Button>
              </div>
            ))}
            <Button variant="ghost" onClick={() => setForm({ ...form, sources: [...form.sources, { title: "", url: "", reviewedAt: null }] })}>
              + Add source
            </Button>
            <p className="text-xs text-slate-600">Sources are links you have checked yourself; CareerOS does not invent them.</p>
          </fieldset>

          {warnings.length > 0 && <Notice tone="amber">{warnings.join(" ")}</Notice>}
          <Button variant="primary" onClick={save} loading={busy === "save"} disabled={overrides.length > 0 && !ack}>
            Save as new version (v{Math.max(...entry.history.map((h) => h.version), entry.effective.version) + 1})
          </Button>

          <div>
            <h4 className="mb-1 text-sm font-medium">Version history</h4>
            <Table
              columns={[
                { key: "v", label: "Version" },
                { key: "owner", label: "Owner" },
                { key: "status", label: "Verification" },
                { key: "reviewed", label: "Reviewed" },
                { key: "created", label: "Created" },
                { key: "active", label: "In use" },
              ]}
              rows={entry.history.map((h) => ({
                __key: h.id,
                v: `v${h.version}`,
                owner: h.userId ? "You" : "System default",
                status: <Badge tone={verificationTone(h.verificationStatus)}>{verificationText(h.verificationStatus)}</Badge>,
                reviewed: h.reviewedAt ? formatDate(h.reviewedAt) : "—",
                created: formatDate(h.createdAt),
                active: h.id === entry.effective.id ? <Badge tone="green">In use</Badge> : "—",
              }))}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
