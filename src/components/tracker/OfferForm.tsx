"use client";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Button, Checkbox, Dialog, Field, Input, Notice, Select, Textarea, toast } from "@/components/ui";
import { numOrNull } from "./common";

export interface OfferRow {
  id: string;
  jobId: string | null;
  applicationId: string | null;
  label: string;
  baseSalary: number | null;
  currency: string | null;
  frequency: string;
  hoursPerWeek: number | null;
  bonus: { type: "fixed" | "percent" | "none"; value: number | null; guaranteed: boolean; note?: string | null } | null;
  equity: { description?: string | null; estimatedAnnualValue: number | null; vesting?: string | null } | null;
  benefits: string | null;
  leaveDays: number | null;
  workModel: string | null;
  probation: string | null;
  notice: string | null;
  relocation: string | null;
  visa: string | null;
  deadline: string | null;
  notes: string | null;
  netEstimate: { value: number | null; currency?: string | null; origin: string; note?: string | null } | null;
  jobTitle: string | null;
  companyName: string | null;
  updatedAt: string;
}

const s = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

function init(o: OfferRow | null, jobId: string | null) {
  return {
    jobId: o?.jobId ?? jobId ?? "",
    label: o?.label ?? "",
    baseSalary: s(o?.baseSalary),
    currency: o?.currency ?? "",
    frequency: o?.frequency ?? "annual",
    hoursPerWeek: s(o?.hoursPerWeek),
    bonusType: o?.bonus?.type ?? "none",
    bonusValue: s(o?.bonus?.value),
    bonusGuaranteed: o?.bonus?.guaranteed ?? false,
    bonusNote: o?.bonus?.note ?? "",
    equityDescription: o?.equity?.description ?? "",
    equityValue: s(o?.equity?.estimatedAnnualValue),
    equityVesting: o?.equity?.vesting ?? "",
    benefits: o?.benefits ?? "",
    leaveDays: s(o?.leaveDays),
    workModel: o?.workModel ?? "",
    probation: o?.probation ?? "",
    notice: o?.notice ?? "",
    relocation: o?.relocation ?? "",
    visa: o?.visa ?? "",
    deadline: o?.deadline ?? "",
    notes: o?.notes ?? "",
    netValue: s(o?.netEstimate?.value),
    netCurrency: o?.netEstimate?.currency ?? "",
    netNote: o?.netEstimate?.note ?? "",
    setStatusOffer: false,
  };
}

/** Create/edit offer terms. Every number is user-entered; the net estimate is always labelled manual. */
export function OfferFormDialog({ open, onClose, offer, jobs, defaultJobId, onSaved }: { open: boolean; onClose: () => void; offer: OfferRow | null; jobs: { jobId: string; title: string; companyName: string | null }[]; defaultJobId: string | null; onSaved: () => void }) {
  const [f, setF] = useState(() => init(offer, defaultJobId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setF(init(offer, defaultJobId));
      setError(null);
    }
  }, [open, offer, defaultJobId]);
  const set = <K extends keyof ReturnType<typeof init>>(k: K, v: ReturnType<typeof init>[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    setBusy(true);
    setError(null);
    const body = {
      ...(offer ? {} : { jobId: f.jobId || null }),
      label: f.label,
      baseSalary: numOrNull(f.baseSalary),
      currency: f.currency.trim().toUpperCase() || null,
      frequency: f.frequency,
      hoursPerWeek: f.frequency === "hourly" ? numOrNull(f.hoursPerWeek) : null,
      bonus: f.bonusType === "none" ? { type: "none", value: null, guaranteed: false } : { type: f.bonusType, value: numOrNull(f.bonusValue), guaranteed: f.bonusGuaranteed, note: f.bonusNote || null },
      equity: f.equityDescription || f.equityValue || f.equityVesting ? { description: f.equityDescription || null, estimatedAnnualValue: numOrNull(f.equityValue), vesting: f.equityVesting || null } : null,
      benefits: f.benefits || null,
      leaveDays: numOrNull(f.leaveDays),
      workModel: f.workModel || null,
      probation: f.probation || null,
      notice: f.notice || null,
      relocation: f.relocation || null,
      visa: f.visa || null,
      deadline: f.deadline || null,
      notes: f.notes || null,
      netEstimate: f.netValue ? { value: numOrNull(f.netValue), currency: f.netCurrency.trim().toUpperCase() || null, note: f.netNote || null } : null,
      setStatusOffer: f.setStatusOffer,
    };
    try {
      if (offer) await api(`/api/offers/${offer.id}`, { method: "PATCH", body });
      else await api("/api/offers", { body });
      toast("Offer saved");
      onSaved();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={offer ? `Edit offer — ${offer.label}` : "Record an offer"}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!f.label.trim()}>
            Save offer
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {!offer && (
          <Field label="Job">{(id) => <Select id={id} value={f.jobId} onChange={(e) => set("jobId", e.target.value)} options={[{ value: "", label: "Not linked to a saved job" }, ...jobs.map((j) => ({ value: j.jobId, label: `${j.title}${j.companyName ? ` — ${j.companyName}` : ""}` }))]} />}</Field>
        )}
        <Field label="Label" required>{(id) => <Input id={id} value={f.label} onChange={(e) => set("label", e.target.value)} maxLength={200} placeholder="e.g. Acme — Senior PM" />}</Field>
        <Field label="Base salary">{(id) => <Input id={id} type="number" min={0} step="any" value={f.baseSalary} onChange={(e) => set("baseSalary", e.target.value)} />}</Field>
        <Field label="Currency (ISO code)">{(id) => <Input id={id} value={f.currency} onChange={(e) => set("currency", e.target.value)} maxLength={3} placeholder="EUR" />}</Field>
        <Field label="Pay frequency">
          {(id) => (
            <Select
              id={id}
              value={f.frequency}
              onChange={(e) => set("frequency", e.target.value)}
              options={[
                { value: "annual", label: "Per year" },
                { value: "monthly", label: "Per month (×12)" },
                { value: "hourly", label: "Per hour (× hours/week × 52)" },
              ]}
            />
          )}
        </Field>
        {f.frequency === "hourly" && <Field label="Hours per week" required>{(id) => <Input id={id} type="number" min={1} max={168} step="any" value={f.hoursPerWeek} onChange={(e) => set("hoursPerWeek", e.target.value)} />}</Field>}
        <Field label="Bonus / variable">
          {(id) => (
            <Select
              id={id}
              value={f.bonusType}
              onChange={(e) => set("bonusType", e.target.value as "none" | "fixed" | "percent")}
              options={[
                { value: "none", label: "None" },
                { value: "fixed", label: "Fixed amount per year" },
                { value: "percent", label: "Percent of base" },
              ]}
            />
          )}
        </Field>
        {f.bonusType !== "none" && (
          <>
            <Field label={f.bonusType === "percent" ? "Bonus target (%)" : "Bonus target (amount)"}>{(id) => <Input id={id} type="number" min={0} step="any" value={f.bonusValue} onChange={(e) => set("bonusValue", e.target.value)} />}</Field>
            <Field label="Bonus note">{(id) => <Input id={id} value={f.bonusNote} onChange={(e) => set("bonusNote", e.target.value)} />}</Field>
            <Checkbox label="Bonus is guaranteed (counts as guaranteed cash)" checked={f.bonusGuaranteed} onChange={(v) => set("bonusGuaranteed", v)} />
          </>
        )}
        <Field label="Equity description">{(id) => <Input id={id} value={f.equityDescription} onChange={(e) => set("equityDescription", e.target.value)} placeholder="e.g. 2,000 RSUs" />}</Field>
        <Field label="Your annual equity value estimate" hint="Your own estimate in the offer currency; leave empty if unknown">{(id) => <Input id={id} type="number" min={0} step="any" value={f.equityValue} onChange={(e) => set("equityValue", e.target.value)} />}</Field>
        <Field label="Vesting">{(id) => <Input id={id} value={f.equityVesting} onChange={(e) => set("equityVesting", e.target.value)} placeholder="e.g. 4 years, 1-year cliff" />}</Field>
        <Field label="Leave (days per year)">{(id) => <Input id={id} type="number" min={0} max={366} value={f.leaveDays} onChange={(e) => set("leaveDays", e.target.value)} />}</Field>
        <Field label="Work model">{(id) => <Input id={id} value={f.workModel} onChange={(e) => set("workModel", e.target.value)} placeholder="remote / hybrid / onsite" />}</Field>
        <Field label="Decision deadline">{(id) => <Input id={id} type="date" value={f.deadline} onChange={(e) => set("deadline", e.target.value)} />}</Field>
        <Field label="Probation">{(id) => <Input id={id} value={f.probation} onChange={(e) => set("probation", e.target.value)} />}</Field>
        <Field label="Notice period">{(id) => <Input id={id} value={f.notice} onChange={(e) => set("notice", e.target.value)} />}</Field>
        <Field label="Relocation">{(id) => <Input id={id} value={f.relocation} onChange={(e) => set("relocation", e.target.value)} />}</Field>
        <Field label="Visa / sponsorship">{(id) => <Input id={id} value={f.visa} onChange={(e) => set("visa", e.target.value)} />}</Field>
        <Field label="Benefits" className="sm:col-span-2">{(id) => <Textarea id={id} value={f.benefits} onChange={(e) => set("benefits", e.target.value)} />}</Field>
        <Field label="Notes" className="sm:col-span-2 lg:col-span-3">{(id) => <Textarea id={id} value={f.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
      </div>
      <fieldset className="mt-4 rounded-md border border-slate-200 p-3">
        <legend className="px-1 text-sm font-medium text-slate-800">Net (after-tax) estimate — manual</legend>
        <p className="mb-2 text-xs text-slate-500">CareerOS does not calculate taxes. If you have your own estimate (e.g. from an adviser or payslip calculator), enter it here; it is always labelled as manual.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Annual net estimate">{(id) => <Input id={id} type="number" step="any" value={f.netValue} onChange={(e) => set("netValue", e.target.value)} />}</Field>
          <Field label="Currency">{(id) => <Input id={id} value={f.netCurrency} onChange={(e) => set("netCurrency", e.target.value)} maxLength={3} />}</Field>
          <Field label="Basis / note">{(id) => <Input id={id} value={f.netNote} onChange={(e) => set("netNote", e.target.value)} />}</Field>
        </div>
      </fieldset>
      {f.jobId && <div className="mt-3"><Checkbox label="Also set the application status to Offer" checked={f.setStatusOffer} onChange={(v) => set("setStatusOffer", v)} /></div>}
      {error && (
        <div className="mt-3">
          <Notice tone="red">{error}</Notice>
        </div>
      )}
    </Dialog>
  );
}
