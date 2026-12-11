/** Pure helpers for product teardowns (FR-20): section catalogue, hypothesis enforcement and exports. */
import type { ArtifactSection } from "../db/schema";

export const TEARDOWN_SECTIONS = [
  { key: "target_users", title: "Target users", observed: true },
  { key: "user_journeys", title: "User journeys", observed: true },
  { key: "business_model", title: "Business model", observed: true },
  { key: "competitor_comparison", title: "Competitor comparison", observed: true },
  { key: "pain_points", title: "Observed pain points", observed: true },
  { key: "proposed_metrics", title: "Proposed metrics", observed: false },
  { key: "opportunities", title: "Product opportunities", observed: false },
  { key: "prioritisation", title: "Prioritisation hypotheses", observed: false },
  { key: "roadmap", title: "Roadmap", observed: false },
  { key: "plan_30_60_90", title: "30/60/90-day plan", observed: false },
] as const;

export type TeardownKey = (typeof TEARDOWN_SECTIONS)[number]["key"];
export const TEARDOWN_KEYS = TEARDOWN_SECTIONS.map((s) => s.key) as string[];

/** Sections that are proposals by nature (metrics, experiments, roadmap, plans) — always hypothetical. */
export const ALWAYS_HYPOTHETICAL = new Set<string>(TEARDOWN_SECTIONS.filter((s) => !s.observed).map((s) => s.key));

export function sectionTitle(key: string) {
  return TEARDOWN_SECTIONS.find((s) => s.key === key)?.title ?? key;
}

/**
 * Enforce labels: proposal sections are always hypothetical; observed sections without any source are
 * marked hypothetical (unverified) with a warning. Returns the corrected section and any warning.
 */
export function enforceSectionRules(s: ArtifactSection): { section: ArtifactSection; warning: string | null } {
  if (ALWAYS_HYPOTHETICAL.has(s.key)) return { section: { ...s, isHypothetical: true }, warning: null };
  if (!s.sourceIds.length && s.content.trim()) {
    return { section: { ...s, isHypothetical: true }, warning: `${s.title}: no source supports this section, so it is labelled unverified/hypothetical.` };
  }
  return { section: s, warning: null };
}

export interface ExportSource {
  id: string;
  title: string | null;
  url: string | null;
  publisher: string | null;
  publishedAt: string | null;
  retrievedAt: string;
}

function label(s: ArtifactSection) {
  return s.isHypothetical ? (ALWAYS_HYPOTHETICAL.has(s.key) ? "Hypothesis (not observed)" : "Unverified / hypothetical") : "Observed (sourced)";
}

function refs(s: ArtifactSection, sources: ExportSource[]) {
  const idx = s.sourceIds.map((id) => sources.findIndex((x) => x.id === id) + 1).filter((n) => n > 0);
  return idx.length ? idx.map((n) => `[${n}]`).join(" ") : "none";
}

function sourceLine(s: ExportSource, i: number) {
  return `${i + 1}. ${s.title ?? "Untitled source"}${s.url ? ` — ${s.url}` : " — pasted text"}${s.publisher ? ` (${s.publisher})` : ""}; published ${s.publishedAt?.slice(0, 10) ?? "unknown"}; retrieved ${s.retrievedAt.slice(0, 10)}`;
}

export function teardownToMarkdown(a: { title: string; subject: string | null; companyName?: string | null; sections: ArtifactSection[]; assumptions: string[]; unknowns: string[] }, sources: ExportSource[]): string {
  const out: string[] = [`# ${a.title}`, ""];
  if (a.companyName || a.subject) out.push(`Company: ${a.companyName ?? "unknown"} · Product: ${a.subject ?? "unknown"}`, "");
  out.push("> Observed facts cite numbered sources. Metrics, experiments, roadmap and plans are hypotheses, not internal knowledge.", "");
  for (const s of a.sections) {
    out.push(`## ${s.title}`, "", `_${label(s)} · Sources: ${refs(s, sources)}_`, "", s.content.trim() || "_(empty)_", "");
  }
  if (a.assumptions.length) out.push("## Assumptions", "", ...a.assumptions.map((x) => `- ${x}`), "");
  if (a.unknowns.length) out.push("## Unknowns", "", ...a.unknowns.map((x) => `- ${x}`), "");
  out.push("## Sources", "", ...(sources.length ? sources.map(sourceLine) : ["No sources recorded."]), "");
  return out.join("\n");
}

export function teardownToText(a: Parameters<typeof teardownToMarkdown>[0], sources: ExportSource[]): string {
  const out: string[] = [a.title.toUpperCase(), ""];
  if (a.companyName || a.subject) out.push(`Company: ${a.companyName ?? "unknown"} | Product: ${a.subject ?? "unknown"}`, "");
  out.push("Observed facts cite numbered sources. Metrics, experiments, roadmap and plans are hypotheses.", "");
  for (const s of a.sections) {
    out.push(s.title.toUpperCase(), `${label(s)} | Sources: ${refs(s, sources)}`, "", stripMd(s.content.trim()) || "(empty)", "");
  }
  if (a.assumptions.length) out.push("ASSUMPTIONS", ...a.assumptions.map((x) => `- ${x}`), "");
  if (a.unknowns.length) out.push("UNKNOWNS", ...a.unknowns.map((x) => `- ${x}`), "");
  out.push("SOURCES", ...(sources.length ? sources.map(sourceLine) : ["No sources recorded."]), "");
  return out.join("\n");
}

function stripMd(s: string) {
  return s
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1");
}
