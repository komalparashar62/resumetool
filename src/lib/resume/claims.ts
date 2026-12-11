/**
 * Deterministic claim checks (FR-09): every factual entry must cite approved records; numbers must come from
 * the cited evidence; project stage claims must not exceed what approved evidence supports; ownership verbs
 * vs team contributions; duplicates; conflicting dates. Pure — the service builds the FactIndex from the DB.
 */
import type { ProjectStatus, ResumeContent, ResumeEntry, ResumeSection } from "../db/schema";
import { assertedStage, exceedsClaimableStage } from "../profile/rules";
import type { ResumeWarning } from "./types";
import { jaccard, normText } from "./diff";

export type FactKind = "evidence" | "experience" | "project" | "skill" | "education" | "certification";
export interface FactRecord {
  id: string;
  kind: FactKind;
  /** All approved text for this record (claim + metric fields / names / grades) used for number checks. */
  text: string;
  contribution?: string | null;
  /** Project this record belongs to (evidence parented on a project, or the project itself). */
  projectId?: string | null;
}
export interface FactIndex {
  records: Record<string, FactRecord>;
  /** maxClaimableStage per approved project id. */
  projectClaimable: Record<string, ProjectStatus | null>;
  experiences: { id: string; title: string; startDate: string | null; endDate: string | null; isCurrent: boolean }[];
}

export const BLOCKING_CODES = new Set(["unsupported_claim", "unsupported_metric", "stage_claim"]);
export function isBlockingWarning(w: { code: string }) {
  return BLOCKING_CODES.has(w.code);
}

/** Numeric tokens in text, normalised ("1,200" → "1200", "3.50" → "3.5"). Ignores digits glued to letters on the left (S3, EC2). */
export function extractNumbers(text: string): string[] {
  const out: string[] = [];
  const re = /(?<![A-Za-z0-9.,])\d+(?:[.,]\d+)*/g;
  for (const m of text.matchAll(re)) {
    let t = m[0];
    // thousands separators: 1,200 / 1.200.000 → digits only when groups are exactly 3 digits
    if (/^\d{1,3}([,]\d{3})+$/.test(t)) t = t.replace(/,/g, "");
    else t = t.replace(/,/g, ".");
    if (/\./.test(t)) t = t.replace(/\.?0+$/, "") || "0";
    out.push(t);
  }
  return out;
}

/** Numbers present in `text` but absent from every source text. */
export function unsupportedNumbers(text: string, sourceTexts: string[]): string[] {
  const allowed = new Set(sourceTexts.flatMap(extractNumbers));
  return [...new Set(extractNumbers(text).filter((n) => !allowed.has(n)))];
}

/** Stage-claim check: returns the asserted stage when it exceeds the claimable stage, else null. */
export function stageClaimViolation(text: string, claimable: ProjectStatus | null): ProjectStatus | null {
  return exceedsClaimableStage(text, claimable) ? assertedStage(text) : null;
}

export const OWNERSHIP_RE = /\b(led|lead|leading|owned|owner of|spearheaded|headed|single-handedly|solely)\b/i;

/** Sections whose entries are factual career claims (not headings or contact). */
const FACTUAL_SECTIONS: ResumeSection["type"][] = ["summary", "experience", "projects", "custom", "skills", "education", "certifications"];

export interface EntryContext {
  entry: ResumeEntry;
  section: ResumeSection;
  item: ResumeSection["items"][number];
}

export function checkEntry(ctx: EntryContext, facts: FactIndex): ResumeWarning[] {
  const { entry, section, item } = ctx;
  const text = entry.text.trim();
  if (!text || !FACTUAL_SECTIONS.includes(section.type)) return [];
  const out: ResumeWarning[] = [];
  const cited = entry.evidenceIds.map((id) => facts.records[id]).filter((r): r is FactRecord => !!r);
  const short = text.length > 80 ? text.slice(0, 77) + "…" : text;
  if (!cited.length) {
    if (entry.manual) out.push({ code: "uncited_manual", message: `Edited text cites no approved evidence — confirm it is accurate: "${short}"`, entryId: entry.id });
    else out.push({ code: "unsupported_claim", message: `No approved evidence or record supports: "${short}"`, entryId: entry.id });
  }
  // Numbers must appear in cited evidence (claim text or metric fields). Item heading/dates are deterministic sources.
  const sources = cited.map((r) => r.text);
  const bad = unsupportedNumbers(text, sources);
  if (bad.length) out.push({ code: "unsupported_metric", message: `Number(s) ${bad.join(", ")} not found in the cited evidence: "${short}"`, entryId: entry.id });
  // Stage claims against cited project(s) or the project this item represents.
  const projectIds = new Set<string>();
  for (const r of cited) if (r.projectId) projectIds.add(r.projectId);
  if (section.type === "projects" && item.sourceId && item.sourceId in facts.projectClaimable) projectIds.add(item.sourceId);
  for (const pid of projectIds) {
    const claimable = facts.projectClaimable[pid] ?? null;
    const v = stageClaimViolation(text, claimable);
    if (v) {
      out.push({ code: "stage_claim", message: `Claims a "${v}" outcome but the project's approved stage is "${claimable ?? "unknown"}": "${short}"`, entryId: entry.id });
      break;
    }
  }
  if (OWNERSHIP_RE.test(text) && cited.some((r) => r.contribution === "team")) {
    out.push({ code: "inflated_ownership", message: `Ownership wording ("${OWNERSHIP_RE.exec(text)?.[0]}") but the cited evidence records a team contribution: "${short}"`, entryId: entry.id });
  }
  return out;
}

export function checkResumeContent(content: ResumeContent, facts: FactIndex): ResumeWarning[] {
  const out: ResumeWarning[] = [];
  const ctxs: EntryContext[] = content.sections.flatMap((section) => section.items.flatMap((item) => item.entries.map((entry) => ({ entry, section, item }))));
  for (const c of ctxs) out.push(...checkEntry(c, facts));
  // Duplicate / near-duplicate bullets.
  const bullets = ctxs.filter((c) => c.entry.text.trim() && c.section.type !== "skills");
  for (let i = 0; i < bullets.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = bullets[i].entry.text;
      const b = bullets[j].entry.text;
      if (normText(a) === normText(b) || (a.length > 30 && jaccard(a, b) >= 0.85)) {
        out.push({ code: "duplicate_bullet", message: `Duplicates another bullet: "${a.length > 80 ? a.slice(0, 77) + "…" : a}"`, entryId: bullets[i].entry.id });
        break;
      }
    }
  }
  // Conflicting dates in source experiences referenced by the resume.
  const usedExp = new Set(content.sections.filter((s) => s.type === "experience").flatMap((s) => s.items.map((i) => i.sourceId).filter(Boolean)));
  for (const e of facts.experiences) {
    if (!usedExp.has(e.id)) continue;
    if (e.startDate && e.endDate && !e.isCurrent && e.endDate < e.startDate) out.push({ code: "conflicting_dates", message: `"${e.title}" ends (${e.endDate}) before it starts (${e.startDate}). Fix the dates in Career profile.` });
    if (e.isCurrent && e.endDate) out.push({ code: "conflicting_dates", message: `"${e.title}" is marked current but also has an end date (${e.endDate}).` });
  }
  return out;
}

/** Re-check a single suggested text (recruiter suggestions) against the facts its entry cites. */
export function checkSuggestedText(text: string, evidenceIds: string[], facts: FactIndex, section: ResumeSection, item: ResumeSection["items"][number]): ResumeWarning[] {
  return checkEntry({ entry: { id: "suggestion", text, evidenceIds, requirementIds: [] }, section, item }, facts).filter(isBlockingWarning);
}
