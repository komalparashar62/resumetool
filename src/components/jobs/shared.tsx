"use client";
import React from "react";
import { Badge, cx } from "@/components/ui";

export type Tone = "neutral" | "green" | "amber" | "red" | "blue" | "violet";

export const MATCH_LABEL: Record<string, string> = { supported: "Supported", partial: "Partial", none: "No evidence", unknown: "Unknown / not assessable", contradicted: "Contradicted" };
export const MATCH_TONE: Record<string, Tone> = { supported: "green", partial: "amber", none: "red", unknown: "neutral", contradicted: "red" };
export const MANDATORY_LABEL: Record<string, string> = { mandatory: "Mandatory", preferred: "Preferred", unclear: "Unclear" };
export const PRIORITY_LABEL: Record<string, string> = { high: "High priority", medium: "Medium priority", low: "Low priority" };
export const CATEGORY_LABEL: Record<string, string> = {
  skill: "Skill",
  tool: "Tool",
  experience: "Experience",
  responsibility: "Responsibility",
  qualification: "Qualification",
  language: "Language",
  location: "Location",
  work_authorisation: "Work authorisation",
  licence: "Licence",
  domain: "Domain",
  soft_skill: "Soft skill",
  other: "Other",
};
export const ELIG_LABEL: Record<string, string> = { meets: "Meets", does_not_meet: "Does not meet", unknown: "Unknown", not_applicable: "Not applicable" };
export const ELIG_TONE: Record<string, Tone> = { meets: "green", does_not_meet: "red", unknown: "amber", not_applicable: "neutral" };
export const PREF_LABEL: Record<string, string> = { match: "Matches", partial: "Partly matches", mismatch: "Does not match", unknown: "Unknown" };
export const PREF_TONE: Record<string, Tone> = { match: "green", partial: "amber", mismatch: "red", unknown: "neutral" };
export const KIND_LABEL: Record<string, string> = { ai: "AI matching", rescore: "Recalculated", manual: "Manual" };

export const options = (rec: Record<string, string>, all?: string) => [...(all ? [{ value: "", label: all }] : []), ...Object.entries(rec).map(([value, label]) => ({ value, label }))];

export function MatchBadge({ state }: { state: string | null | undefined }) {
  if (!state) return <Badge tone="neutral">Not analysed</Badge>;
  return <Badge tone={MATCH_TONE[state] ?? "neutral"}>{MATCH_LABEL[state] ?? state}</Badge>;
}
export function EligBadge({ state }: { state: string }) {
  return <Badge tone={ELIG_TONE[state] ?? "neutral"}>{ELIG_LABEL[state] ?? state}</Badge>;
}
export function PrefBadge({ state }: { state: string }) {
  return <Badge tone={PREF_TONE[state] ?? "neutral"}>{PREF_LABEL[state] ?? state}</Badge>;
}

export function pct(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : `${Math.round(n * 10) / 10}%`;
}

export function ScoreCard({ label, value, sub, tone = "neutral", help }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: Tone; help?: string }) {
  const border = { neutral: "border-slate-200", green: "border-green-300", amber: "border-amber-300", red: "border-red-300", blue: "border-blue-300", violet: "border-violet-300" }[tone];
  return (
    <div className={cx("rounded-lg border bg-white p-3", border)} title={help}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
      {sub && <div className="mt-1 text-xs text-slate-600">{sub}</div>}
    </div>
  );
}

export interface FactRef {
  id: string;
  type: string;
  text: string;
  status: string;
}

export function FactList({ facts }: { facts: FactRef[] }) {
  if (!facts.length) return <p className="text-sm text-slate-500">No linked evidence.</p>;
  return (
    <ul className="space-y-1 text-sm">
      {facts.map((f) => (
        <li key={f.id} className="rounded border border-slate-200 bg-slate-50 px-2 py-1">
          <span className="mr-1 text-xs uppercase text-slate-500">{f.type}</span>
          {f.text}
          {f.status !== "approved" && (
            <span className="ml-1">
              <Badge tone="amber">{f.status} — no longer approved</Badge>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

export interface DuplicateCandidate {
  jobId: string;
  title: string;
  companyName: string | null;
  locationText: string | null;
  status: string;
  archived: boolean;
  createdAt: string;
  reasons: string[];
  reasonText: string;
}
