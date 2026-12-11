"use client";
import Link from "next/link";
import { useState } from "react";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, LoadingState, PageHeader, Section, Table, toast } from "@/components/ui";
import { OfferFormDialog, type OfferRow } from "./OfferForm";
import { NegotiationDialog } from "./NegotiationDialog";
import { ScenarioPanel } from "./ScenarioPanel";
import { money, TrackerNav } from "./common";

const FREQ: Record<string, string> = { annual: "/ year", monthly: "/ month", hourly: "/ hour" };

/** FR-27: offers per job, side-by-side comparison scenarios and negotiation plans. */
export function OffersClient({ initialJobId }: { initialJobId: string | null }) {
  const offers = useApi<{ offers: OfferRow[] }>("/api/offers");
  const jobs = useApi<{ rows: { jobId: string; title: string; companyName: string | null }[] }>("/api/applications");
  const [editing, setEditing] = useState<OfferRow | "new" | null>(initialJobId ? "new" : null);
  const [negotiating, setNegotiating] = useState<OfferRow | null>(null);
  const [deleting, setDeleting] = useState<OfferRow | null>(null);
  const [busy, setBusy] = useState(false);
  const list = offers.data?.offers ?? [];

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/offers/${deleting.id}`, { method: "DELETE" });
      toast("Offer deleted");
      setDeleting(null);
      void offers.mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title="Offers" description="Record offer terms, compare offers with your own weights and dated or manual exchange rates, and prepare negotiation drafts. No exchange or tax rates are invented." actions={<Button variant="primary" onClick={() => setEditing("new")}>Record offer</Button>} />
      <TrackerNav />
      {offers.isLoading && <LoadingState label="Loading offers…" />}
      {offers.error && <ErrorState error={offers.error} onRetry={() => offers.mutate()} />}
      {offers.data && list.length === 0 && <EmptyState title="No offers recorded" description="When you receive an offer, record its terms here to compare it and plan a negotiation." action={<Button variant="primary" onClick={() => setEditing("new")}>Record offer</Button>} />}
      {list.length > 0 && (
        <Section title="Offers" className="mb-4">
          <Table
            columns={[
              { key: "label", label: "Offer" },
              { key: "job", label: "Job" },
              { key: "base", label: "Base" },
              { key: "bonus", label: "Bonus" },
              { key: "equity", label: "Equity" },
              { key: "deadline", label: "Deadline" },
              { key: "actions", label: "Actions" },
            ]}
            rows={list.map((o) => ({
              __key: o.id,
              label: <span className="font-medium">{o.label}</span>,
              job: o.jobId ? (
                <Link className="text-indigo-700 underline" href={`/jobs/${o.jobId}/application`}>
                  {o.jobTitle}
                  {o.companyName ? ` — ${o.companyName}` : ""}
                </Link>
              ) : (
                "—"
              ),
              base: o.baseSalary === null ? "Unknown" : `${money(o.baseSalary, o.currency)} ${FREQ[o.frequency] ?? o.frequency}${o.frequency === "hourly" ? ` · ${o.hoursPerWeek ?? "?"} h/wk` : ""}`,
              bonus: !o.bonus || o.bonus.type === "none" ? "None" : `${o.bonus.type === "percent" ? `${o.bonus.value ?? "?"}%` : money(o.bonus.value, o.currency)} ${o.bonus.guaranteed ? "(guaranteed)" : "(variable)"}`,
              equity: o.equity ? (o.equity.estimatedAnnualValue === null ? (o.equity.description ?? "Value unknown") : `${money(o.equity.estimatedAnnualValue, o.currency)}/yr est.`) : "None",
              deadline: o.deadline ? <Badge tone="amber">{o.deadline}</Badge> : "—",
              actions: (
                <div className="flex flex-wrap gap-1">
                  <Button variant="ghost" onClick={() => setEditing(o)}>
                    Edit
                  </Button>
                  <Button variant="ghost" onClick={() => setNegotiating(o)}>
                    Negotiate
                  </Button>
                  <Button variant="ghost" onClick={() => setDeleting(o)}>
                    Delete
                  </Button>
                </div>
              ),
            }))}
          />
        </Section>
      )}
      {offers.data && <ScenarioPanel offers={list} />}
      <OfferFormDialog open={editing !== null} onClose={() => setEditing(null)} offer={editing === "new" ? null : editing} jobs={jobs.data?.rows ?? []} defaultJobId={initialJobId} onSaved={() => offers.mutate()} />
      <NegotiationDialog offer={negotiating} onClose={() => setNegotiating(null)} />
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} loading={busy} danger title="Delete offer?" confirmLabel="Delete" impact={<p>“{deleting?.label}” will be deleted and removed from any saved comparison scenarios. Saved negotiation plans remain in your artifacts. The job timeline records the deletion.</p>} />
    </div>
  );
}
