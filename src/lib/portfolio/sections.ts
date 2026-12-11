/**
 * Portfolio studio pure helpers (FR-21): section model, product-status (stage) enforcement, explicit missing
 * outcomes, deterministic manual drafts from approved project fields, and Markdown rendering with redaction.
 */
import type { ArtifactSection, ProjectStatus } from "../db/schema";
import { exceedsClaimableStage } from "../profile/rules";
import { splitSentences } from "../outreach/checks";
import { redact } from "./redaction";

export const PORTFOLIO_TYPES = ["case_study", "one_pager", "portfolio_copy", "presentation_outline"] as const;
export type PortfolioType = (typeof PORTFOLIO_TYPES)[number];
export const PORTFOLIO_TYPE_LABEL: Record<PortfolioType, string> = {
  case_study: "Case study",
  one_pager: "One-page summary",
  portfolio_copy: "Portfolio copy",
  presentation_outline: "Presentation outline",
};

export const SECTION_KEYS = ["problem", "role", "discovery", "decisions", "constraints", "execution", "outcome", "learnings"] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export const SECTION_TITLE: Record<SectionKey, string> = {
  problem: "Problem",
  role: "My role",
  discovery: "Discovery",
  decisions: "Key decisions",
  constraints: "Constraints",
  execution: "Execution",
  outcome: "Outcome",
  learnings: "Learnings",
};

export const OUTCOME_NOT_MEASURED = "Outcome not measured.";

/** Remove sentences that claim a stage beyond `claimable` (e.g. "launched" for a design-stage project). */
export function stripStageClaims(text: string, claimable: ProjectStatus | null): { text: string; removed: string[] } {
  const removed: string[] = [];
  const lines = text.split("\n").map((line) => {
    const bullet = /^(\s*(?:[-*•]|\d+[.)])\s+)/.exec(line)?.[1] ?? "";
    const body = line.slice(bullet.length);
    const kept = splitSentences(body).filter((s) => {
      if (exceedsClaimableStage(s, claimable)) {
        removed.push(s.trim());
        return false;
      }
      return true;
    });
    const joined = kept.join(" ").trim();
    if (!joined && body.trim()) return null; // whole line removed
    return bullet + joined;
  });
  return { text: lines.filter((l): l is string => l !== null).join("\n").trim(), removed };
}

/** Missing outcomes must stay explicit. */
export function ensureOutcomeStated(content: string, hasMeasuredOutcome: boolean): string {
  const c = content.trim();
  if (!c) return OUTCOME_NOT_MEASURED;
  if (!hasMeasuredOutcome && !/not (been )?measured/i.test(c)) return `${OUTCOME_NOT_MEASURED} ${c}`;
  return c;
}

export interface ManualProject {
  id: string;
  name: string;
  businessProblem?: string | null;
  contextDomain?: string | null;
  users?: string | null;
  scope?: string | null;
  personalRole?: string | null;
  ownership?: string | null;
  decisions?: string | null;
  collaboration?: string | null;
  technicalInvolvement?: string | null;
  outcome?: string | null;
  projectStatus?: ProjectStatus | null;
}
export interface ManualEvidence {
  id: string;
  parentId?: string | null;
  claim: string;
}

/**
 * Manual path (no AI provider): build sections directly from approved project fields. Empty fields become explicit
 * "[add …]" prompts; a missing outcome is "Outcome not measured.".
 */
export function buildManualSections(projects: ManualProject[], evidence: ManualEvidence[]): ArtifactSection[] {
  const multi = projects.length > 1;
  const pick = (f: (p: ManualProject) => (string | null | undefined)[]) =>
    projects
      .map((p) => {
        const v = f(p)
          .filter((x) => x && x.trim())
          .join(" ");
        return v ? (multi ? `${p.name}: ${v}` : v) : "";
      })
      .filter(Boolean)
      .join("\n");
  const evFor = (ids: string[]) => evidence.filter((e) => e.parentId && ids.includes(e.parentId)).map((e) => e.id);
  const allIds = projects.map((p) => p.id);
  const content: Record<SectionKey, string> = {
    problem: pick((p) => [p.businessProblem]) || "[add the problem this project addressed]",
    role: pick((p) => [p.personalRole, p.ownership && `Ownership: ${p.ownership}`]) || "[add your personal role]",
    discovery: pick((p) => [p.users && `Users: ${p.users}`, p.contextDomain && `Context: ${p.contextDomain}`]) || "[add discovery work: users, research, insights]",
    decisions: pick((p) => [p.decisions]) || "[add key decisions and trade-offs]",
    constraints: pick((p) => [p.scope && `Scope: ${p.scope}`]) || "[add constraints: time, budget, technical, regulatory]",
    execution: pick((p) => [p.technicalInvolvement, p.collaboration && `Collaboration: ${p.collaboration}`]) || "[add how the work was executed]",
    outcome: pick((p) => [p.outcome]) || OUTCOME_NOT_MEASURED,
    learnings: "[add what you learned]",
  };
  const statusLine = projects.map((p) => `${p.name}: status ${p.projectStatus ?? "unknown"}`).join("; ");
  return SECTION_KEYS.map((key) => ({
    key,
    title: SECTION_TITLE[key],
    content: key === "outcome" ? `${content.outcome}${statusLine ? `\n(Product status — ${statusLine})` : ""}` : content[key],
    sourceIds: [],
    evidenceIds: key === "outcome" || key === "execution" || key === "decisions" ? evFor(allIds) : [],
    isHypothetical: false,
  }));
}

export interface RenderableArtifact {
  type: string;
  title: string;
  subject?: string | null;
  sections: ArtifactSection[];
  unknowns?: string[];
}

/** Render Markdown with redactions applied. Presentation outlines become a structured slide list. */
export function artifactToMarkdown(a: RenderableArtifact, terms: string[]): string {
  const r = (s: string) => redact(s, terms);
  const lines: string[] = [`# ${r(a.title)}`, ""];
  if (a.type === "presentation_outline") {
    a.sections.forEach((s, i) => {
      lines.push(`## Slide ${i + 1}: ${r(s.title)}`, "");
      for (const l of r(s.content).split("\n")) {
        const t = l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim();
        if (t) lines.push(`- ${t}`);
      }
      lines.push("");
    });
  } else {
    for (const s of a.sections) {
      lines.push(`## ${r(s.title)}`, "", r(s.content).trim(), "");
    }
  }
  if (a.unknowns?.length) {
    lines.push("## Open questions", "", ...a.unknowns.map((u) => `- ${r(u)}`), "");
  }
  return lines.join("\n");
}

/** Plain blocks (heading + paragraphs) for DOCX/PDF rendering, redactions applied. */
export function artifactBlocks(a: RenderableArtifact, terms: string[]): { title: string; sections: { heading: string; paragraphs: string[]; bullets: boolean }[] } {
  const r = (s: string) => redact(s, terms);
  const isOutline = a.type === "presentation_outline";
  return {
    title: r(a.title),
    sections: [
      ...a.sections.map((s, i) => ({
        heading: isOutline ? `Slide ${i + 1}: ${r(s.title)}` : r(s.title),
        paragraphs: r(s.content)
          .split("\n")
          .map((l) => (isOutline ? l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "") : l).trim())
          .filter(Boolean),
        bullets: isOutline,
      })),
      ...(a.unknowns?.length ? [{ heading: "Open questions", paragraphs: a.unknowns.map(r), bullets: true }] : []),
    ],
  };
}
