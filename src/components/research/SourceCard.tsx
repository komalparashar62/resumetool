"use client";
import { Badge, FixtureLabel, formatDate } from "@/components/ui";

export interface SourceView {
  id: string;
  url: string | null;
  title: string | null;
  publisher: string | null;
  publishedAt: string | null;
  retrievedAt: string;
  origin: string;
  snippet?: string | null;
  isFixture: boolean;
  kind: string;
}

const KIND_LABEL: Record<string, string> = {
  official: "Official company source",
  regulator: "Official / regulator",
  news: "News",
  review: "Review site — opinions",
  forum: "Forum / social — opinions",
  user: "Provided by you",
  other: "Web source",
};

export function SourceCard({ source, index }: { source: SourceView; index?: number }) {
  return (
    <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
      <div className="flex flex-wrap items-center gap-1.5">
        {typeof index === "number" && <span className="font-mono text-slate-500">[{index}]</span>}
        {source.url ? (
          <a href={source.url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-indigo-700 underline">
            {source.title || source.url}
          </a>
        ) : (
          <span className="font-medium">{source.title || "Pasted text"}</span>
        )}
        <Badge tone={source.kind === "review" || source.kind === "forum" ? "amber" : source.kind === "official" || source.kind === "regulator" ? "green" : "neutral"}>{KIND_LABEL[source.kind] ?? source.kind}</Badge>
        <FixtureLabel isFixture={source.isFixture} />
      </div>
      {source.url && <p className="mt-0.5 break-all text-slate-500">{source.url}</p>}
      <p className="mt-0.5 text-slate-500">
        Publisher: {source.publisher ?? "unknown"} · Published: {source.publishedAt ? formatDate(source.publishedAt) : "date unknown"} · Retrieved: {formatDate(source.retrievedAt, true)}
      </p>
    </div>
  );
}

const TYPE_BADGE: Record<string, { tone: "green" | "amber" | "violet" | "red"; label: string }> = {
  fact: { tone: "green", label: "Fact (sourced)" },
  opinion: { tone: "amber", label: "Opinion — not verified company policy" },
  estimate: { tone: "violet", label: "Estimate" },
  unverified: { tone: "red", label: "Unverified — no source" },
};

export interface FindingView {
  id: string;
  section: string;
  claim: string;
  sourceIds: string[];
  type: string;
  confidence: string;
  eventDate?: string | null;
  conflictsWith?: string[];
  stale?: boolean;
  jurisdiction?: string | null;
}

export function FindingItem({ finding, sources }: { finding: FindingView; sources: SourceView[] }) {
  const t = TYPE_BADGE[finding.type] ?? TYPE_BADGE.unverified;
  const cited = finding.sourceIds.map((id) => sources.find((s) => s.id === id)).filter((s): s is SourceView => !!s);
  return (
    <li className="rounded-md border border-slate-200 bg-white p-3">
      <p className="text-sm text-slate-900">{finding.claim}</p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        <Badge tone={t.tone}>{t.label}</Badge>
        <Badge>Confidence: {finding.confidence}</Badge>
        {finding.eventDate && <Badge tone="blue">Event date: {finding.eventDate}</Badge>}
        {finding.jurisdiction && <Badge tone="blue">Jurisdiction: {finding.jurisdiction}</Badge>}
        {finding.stale && (
          <Badge tone="amber" title="The newest cited source is older than about 18 months">
            Possibly outdated
          </Badge>
        )}
        {!!finding.conflictsWith?.length && <Badge tone="red">Conflicting sources</Badge>}
      </div>
      {cited.length > 0 && (
        <div className="mt-2 flex flex-col gap-1.5">
          {cited.map((s) => (
            <SourceCard key={s.id} source={s} />
          ))}
        </div>
      )}
    </li>
  );
}
