"use client";
/** Small client helpers shared by the studio package (outreach, portfolio, mock, feedback, LinkedIn, screening). */
import Link from "next/link";
import { Badge, ErrorState, Notice } from "@/components/ui";
import { ApiError } from "@/lib/client/api";

export interface JobOption {
  id: string;
  title: string;
  companyName: string | null;
  status?: string;
}
export interface EvidenceOption {
  id: string;
  claim: string;
  kind?: string;
}

export const jobLabel = (j: { title: string; companyName: string | null }) => `${j.title}${j.companyName ? ` — ${j.companyName}` : ""}`;

/** Shown when no AI provider is configured: explains the manual path for this screen. */
export function ProviderNotice({ configured, manual }: { configured: boolean; manual: React.ReactNode }) {
  if (configured) return null;
  return (
    <Notice tone="amber" title="AI generation unavailable — no AI provider is configured">
      <p>{manual}</p>
      <p className="mt-1">
        <Link href="/settings?tab=providers" className="font-medium underline">
          Set up a provider
        </Link>
      </p>
    </Notice>
  );
}

/** Error display that highlights the manual alternative when the provider is not configured. */
export function ActionError({ error, onRetry, manual }: { error: unknown; onRetry?: () => void; manual?: string }) {
  if (!error) return null;
  const code = error instanceof ApiError ? error.code : undefined;
  return (
    <div className="space-y-2">
      <ErrorState error={error} onRetry={onRetry} title={code === "provider_not_configured" ? "AI provider not configured" : "Action failed"} />
      {code === "provider_not_configured" && manual && <p className="text-sm text-slate-700">{manual}</p>}
    </div>
  );
}

export function EvidenceChips({ ids, evidence }: { ids: string[]; evidence: { id: string; claim: string; status?: string }[] }) {
  if (!ids.length) return <span className="text-xs text-slate-500">No evidence linked</span>;
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Linked evidence">
      {ids.map((id) => {
        const e = evidence.find((x) => x.id === id);
        return (
          <li key={id}>
            <Badge tone={e?.status && e.status !== "approved" ? "amber" : "blue"} title={e?.claim ?? "Evidence no longer available"}>
              {e ? (e.claim.length > 60 ? e.claim.slice(0, 59) + "…" : e.claim) : "Evidence removed"}
              {e?.status && e.status !== "approved" ? ` (${e.status})` : ""}
            </Badge>
          </li>
        );
      })}
    </ul>
  );
}

export function WarningList({ title = "Checks and warnings", items }: { title?: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <Notice tone="amber" title={title}>
      <ul className="list-disc pl-5">
        {items.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ul>
    </Notice>
  );
}
