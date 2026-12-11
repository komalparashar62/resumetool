"use client";
import React from "react";
import { Badge } from "@/components/ui";
import { BLOCKING_CODES } from "@/lib/resume/claims";

export interface VersionSummary {
  id: string;
  jobId: string | null;
  version: number;
  name: string;
  status: string;
  localeCode: string;
  localeRuleVersion: number | null;
  source: string;
  stale: boolean;
  parentVersionId: string | null;
  model: string | null;
  isFixture: boolean;
  warningsCount: number;
  blockingCount: number;
  validationPassed: boolean | null;
  manualException: string | null;
  createdAt: string;
}
export interface LocaleOption {
  code: string;
  name: string;
  version: number;
  verification: string;
}
export interface AiStatus {
  configured: boolean;
  provider: string | null;
  isFixture: boolean;
}

const STATUS: Record<string, { label: string; tone: "neutral" | "green" | "amber" | "violet" | "blue" }> = {
  draft: { label: "Draft", tone: "amber" },
  validated: { label: "Validated", tone: "green" },
  ready: { label: "Ready", tone: "violet" },
  submitted: { label: "Submitted — immutable", tone: "blue" },
};
export function ResumeStatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const SOURCE_LABEL: Record<string, string> = { generated: "Generated", manual: "Manual revision", restored: "Restored", regenerated: "Section regenerated", locale_change: "Locale change" };

export function CheckBadge({ status }: { status: string }) {
  if (status === "pass") return <Badge tone="green">Pass</Badge>;
  if (status === "warn") return <Badge tone="amber">Warn</Badge>;
  if (status === "fail") return <Badge tone="red">Fail</Badge>;
  return <Badge>{status}</Badge>;
}

export { BLOCKING_CODES };
export const WARNING_LABEL: Record<string, string> = {
  unsupported_claim: "Unsupported claim",
  unsupported_metric: "Unsupported number",
  stage_claim: "Stage beyond evidence",
  inflated_ownership: "Possible inflated ownership",
  duplicate_bullet: "Duplicate bullet",
  conflicting_dates: "Conflicting dates",
  locale_unconfirmed: "Location not confirmed",
  locale_fallback: "No country profile",
  contact_missing: "Contact detail missing",
  contact_phone_format: "Phone format",
  uncited_manual: "Edited text without evidence",
  manual_preserved: "Manual edits kept",
  spelling_review: "Spelling",
  skill_dropped: "Skill left out",
  ai_note: "AI note",
};

export function WarningsList({ warnings, onSelectEntry }: { warnings: { code: string; message: string; entryId?: string }[]; onSelectEntry?: (entryId: string) => void }) {
  if (!warnings.length) return <p className="text-sm text-slate-600">No warnings.</p>;
  const sorted = [...warnings].sort((a, b) => Number(BLOCKING_CODES.has(b.code)) - Number(BLOCKING_CODES.has(a.code)));
  return (
    <ul className="space-y-1.5">
      {sorted.map((w, i) => (
        <li key={i} className="flex flex-wrap items-start gap-2 text-sm">
          {BLOCKING_CODES.has(w.code) ? <Badge tone="red">Blocking</Badge> : <Badge tone="amber">Warning</Badge>}
          <span className="font-medium text-slate-800">{WARNING_LABEL[w.code] ?? w.code}:</span>
          <span className="text-slate-700">{w.message}</span>
          {w.entryId && onSelectEntry && (
            <button type="button" className="text-xs text-indigo-700 underline" onClick={() => onSelectEntry(w.entryId!)}>
              Show entry
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

export function useObjectUrl() {
  const ref = React.useRef<string | null>(null);
  React.useEffect(
    () => () => {
      if (ref.current) URL.revokeObjectURL(ref.current);
    },
    [],
  );
  return (blob: Blob) => {
    if (ref.current) URL.revokeObjectURL(ref.current);
    ref.current = URL.createObjectURL(blob);
    return ref.current;
  };
}
