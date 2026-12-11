import "server-only";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import type { ArtifactSection, ProjectStatus } from "../../db/schema";
import { newId, nowIso, uniq } from "../../util";
import { badRequest, conflict } from "../../errors";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { IdMap, loadApprovedContext } from "../context";
import { getOwned } from "../ownership";
import { getUserSettings } from "../settings";
import { maxClaimableStage, stageIndex, exceedsClaimableStage, STAGE_ORDER } from "../../profile/rules";
import { stripUnseenContactDetails, splitSentences } from "../../outreach/checks";
import {
  PORTFOLIO_TYPES,
  PORTFOLIO_TYPE_LABEL,
  SECTION_KEYS,
  SECTION_TITLE,
  buildManualSections,
  ensureOutcomeStated,
  stripStageClaims,
  type PortfolioType,
} from "../../portfolio/sections";
import { countSensitive, normalizeTerms } from "../../portfolio/redaction";
import { renderDocx, renderMarkdown, renderPdf } from "./export";

export const PROMPT_VERSION = "portfolio_generate@1";
type Artifact = typeof schema.artifacts.$inferSelect;
type Project = typeof schema.projects.$inferSelect;
type Evidence = typeof schema.evidence.$inferSelect;

const TYPE_GUIDANCE: Record<PortfolioType, string> = {
  case_study: "A detailed case study: 1–3 paragraphs per section.",
  one_pager: "A one-page summary: 1–3 sentences per section.",
  portfolio_copy: "Concise portfolio website copy in first person: 1–2 sentences per section.",
  presentation_outline: "A presentation outline: each section is one slide with 2–5 short bullet lines starting with '- '.",
};

function rootIdOf(a: Artifact) {
  return a.parentId ?? a.id;
}

/** Approved projects with the highest stage that may be claimed for each. */
export function portfolioOptions(userId: string) {
  const ctx = loadApprovedContext(userId);
  const settings = getUserSettings(userId);
  return {
    projects: ctx.projects.map((p) => ({
      id: p.id,
      name: p.name,
      projectStatus: p.projectStatus,
      claimableStage: maxClaimableStage(p.projectStatus, evidenceForProject(ctx.evidence, p.id)),
      confidentiality: p.confidentiality,
      hasOutcome: !!p.outcome?.trim(),
    })),
    defaultSensitiveTerms: normalizeTerms(settings.sensitiveTerms ?? []),
  };
}

function evidenceForProject(evidence: Evidence[], projectId: string) {
  return evidence.filter((e) => e.parentType === "project" && e.parentId === projectId);
}

export function listPortfolio(userId: string) {
  const rows = getDb()
    .select()
    .from(schema.artifacts)
    .where(and(eq(schema.artifacts.userId, userId), inArray(schema.artifacts.type, [...PORTFOLIO_TYPES])))
    .orderBy(desc(schema.artifacts.createdAt))
    .all();
  const fam = new Map<string, Artifact[]>();
  for (const r of rows) fam.set(rootIdOf(r), [...(fam.get(rootIdOf(r)) ?? []), r]);
  return [...fam.entries()].map(([rootId, list]) => {
    const latest = list.reduce((a, b) => (b.version > a.version ? b : a));
    return { rootId, versions: list.length, latest: { id: latest.id, type: latest.type, title: latest.title, version: latest.version, redactionApproved: latest.redactionApproved, stale: latest.stale, createdAt: latest.createdAt, projectIds: latest.projectIds, model: latest.model } };
  });
}

function getPortfolioArtifact(userId: string, id: string): Artifact {
  const a = getOwned(schema.artifacts, id, userId, "Portfolio item");
  if (!(PORTFOLIO_TYPES as readonly string[]).includes(a.type)) throw badRequest("Not a portfolio item");
  return a;
}

export function getArtifactDetail(userId: string, id: string) {
  const a = getPortfolioArtifact(userId, id);
  const db = getDb();
  const root = rootIdOf(a);
  const history = db
    .select({ id: schema.artifacts.id, version: schema.artifacts.version, createdAt: schema.artifacts.createdAt, model: schema.artifacts.model, redactionApproved: schema.artifacts.redactionApproved })
    .from(schema.artifacts)
    .where(and(eq(schema.artifacts.userId, userId), or(eq(schema.artifacts.id, root), eq(schema.artifacts.parentId, root))))
    .orderBy(desc(schema.artifacts.version))
    .all();
  const evIds = uniq(a.sections.flatMap((s) => s.evidenceIds));
  const evidence = evIds.length
    ? db.select({ id: schema.evidence.id, claim: schema.evidence.claim, status: schema.evidence.status }).from(schema.evidence).where(and(eq(schema.evidence.userId, userId), inArray(schema.evidence.id, evIds))).all()
    : [];
  const projects = a.projectIds.length
    ? db.select({ id: schema.projects.id, name: schema.projects.name, projectStatus: schema.projects.projectStatus, confidentiality: schema.projects.confidentiality }).from(schema.projects).where(and(eq(schema.projects.userId, userId), inArray(schema.projects.id, a.projectIds))).all()
    : [];
  const texts = [a.title, ...a.sections.flatMap((s) => [s.title, s.content]), ...a.unknowns];
  return { artifact: a, history, evidence, projects, sensitiveMatchCount: countSensitive(texts, a.sensitiveTerms) };
}

function loadSelectedProjects(userId: string, projectIds: string[]) {
  const ctx = loadApprovedContext(userId);
  const projects = projectIds.map((id) => ctx.projects.find((p) => p.id === id));
  if (!projectIds.length) throw badRequest("Select at least one approved project");
  if (projects.some((p) => !p)) throw badRequest("Only approved projects can be used in the portfolio studio");
  return { ctx, projects: projects as Project[] };
}

function defaultTerms(userId: string, projects: Project[]): string[] {
  const settings = getUserSettings(userId);
  return normalizeTerms([...(settings.sensitiveTerms ?? []), ...projects.filter((p) => p.confidentiality === "confidential").map((p) => p.name)]);
}

const minStage = (stages: (ProjectStatus | null)[]): ProjectStatus | null => {
  const idx = stages.map(stageIndex);
  const m = Math.min(...idx);
  return m >= 0 ? STAGE_ORDER[m] : null;
};
const maxStage = (stages: (ProjectStatus | null)[]): ProjectStatus | null => {
  const m = Math.max(...stages.map(stageIndex));
  return m >= 0 ? STAGE_ORDER[m] : null;
};

const GenOut = z.object({
  title: z.string(),
  sections: z.array(z.object({ key: z.enum(SECTION_KEYS), content: z.string(), evidence: z.array(z.string()), projects: z.array(z.string()) })),
  unknowns: z.array(z.string()),
  warnings: z.array(z.string()),
});

export interface GenerateInput {
  projectIds: string[];
  type: PortfolioType;
  mode: "ai" | "manual";
  audience?: string | null;
}

export async function generatePortfolio(userId: string, input: GenerateInput) {
  const { ctx, projects } = loadSelectedProjects(userId, input.projectIds);
  const claimable = new Map(projects.map((p) => [p.id, maxClaimableStage(p.projectStatus, evidenceForProject(ctx.evidence, p.id))]));
  const projEvidence = ctx.evidence.filter((e) => e.parentType === "project" && e.parentId && input.projectIds.includes(e.parentId));
  const hasMeasured = projects.some((p) => !!p.outcome?.trim()) || projEvidence.some((e) => !!e.metricValue);
  const warnings: string[] = [];
  const unknowns: string[] = projects.filter((p) => !p.outcome?.trim()).map((p) => `No outcome recorded for ${p.name}.`);
  let sections: ArtifactSection[];
  let title: string;
  let model: string | null = null;
  let promptVersion = "manual";
  let isFixture = false;

  if (input.mode === "manual") {
    sections = buildManualSections(projects, projEvidence);
    title = `${PORTFOLIO_TYPE_LABEL[input.type]}: ${projects.map((p) => p.name).join(", ")}`;
  } else {
    const ids = new IdMap();
    const lines: string[] = ["SELECTED APPROVED PROJECTS (only these facts may be used):"];
    for (const p of projects) {
      const pa = ids.alias(p.id, "PR");
      lines.push(
        `[${pa}] ${p.name} — STATUS: ${p.projectStatus ?? "unknown"}; HIGHEST CLAIMABLE STAGE: ${claimable.get(p.id) ?? "unknown"} (never describe it beyond this; a design/concept was NOT deployed)`,
        ...[
          ["problem", p.businessProblem],
          ["domain", p.contextDomain],
          ["users", p.users],
          ["scope", p.scope],
          ["personal role", p.personalRole],
          ["ownership", p.ownership],
          ["decisions", p.decisions],
          ["collaboration", p.collaboration],
          ["technical involvement", p.technicalInvolvement],
          ["outcome", p.outcome || "NOT RECORDED — state 'Outcome not measured'"],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => `  ${k}: ${v}`),
      );
      for (const e of evidenceForProject(ctx.evidence, p.id)) {
        const metric = e.metricValue ? ` metric: ${e.metricName ?? ""} ${e.metricValue}${e.metricUnit ? " " + e.metricUnit : ""}${e.timeframe ? ` over ${e.timeframe}` : ""}` : "";
        lines.push(`  [${ids.alias(e.id, "EV")}] (${e.kind}; contribution: ${e.contribution}${e.outcomeStage ? `; stage: ${e.outcomeStage}` : ""}) ${e.claim}${metric}`);
      }
    }
    const evidenceAliases = projEvidence.map((e) => ids.aliasOf(e.id)!).filter(Boolean);
    const projectAliases = projects.map((p) => ids.aliasOf(p.id)!);
    const prompt = [
      `ARTIFACT TYPE: ${PORTFOLIO_TYPE_LABEL[input.type]}`,
      `GUIDANCE: ${TYPE_GUIDANCE[input.type]}`,
      `SECTIONS (all required, in order): ${SECTION_KEYS.join(", ")}`,
      lines.join("\n"),
      input.audience?.trim() ? untrusted("audience", input.audience) : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const r = await runStructured(
      userId,
      {
        workflow: "portfolio_generate",
        schemaName: "portfolio_generate",
        system: system(
          "Write a portfolio piece from the selected approved projects. Produce every section (problem, role, discovery, decisions, constraints, execution, outcome, learnings). Cite evidence aliases (EV…) and project aliases (PR…) per section. Preserve each project's status: never say a concept/design was launched, deployed, shipped or measured. If an outcome is missing, write 'Outcome not measured.' Do not invent metrics, users, screenshots, images or results. Where information is missing write a clear '[add …]' prompt and list it under unknowns.",
        ),
        prompt,
        schema: GenOut,
        fixtureInput: { type: input.type, projectAliases, evidenceAliases, projectNames: projects.map((p) => p.name), hasOutcome: hasMeasured },
      },
      {
        promptVersion: PROMPT_VERSION,
        inputRefs: { projectIds: input.projectIds, type: input.type },
        validate: (d: z.infer<typeof GenOut>) => [
          ...d.sections.flatMap((s) => ids.unknown(s.evidence, "EV").map((a) => `unknown evidence id ${a}`)),
          ...d.sections.flatMap((s) => ids.unknown(s.projects, "PR").map((a) => `unknown project id ${a}`)),
        ],
      },
    );
    model = r.model;
    promptVersion = r.promptVersion;
    isFixture = r.isFixture;
    title = r.data.title || `${PORTFOLIO_TYPE_LABEL[input.type]}: ${projects.map((p) => p.name).join(", ")}`;
    unknowns.push(...r.data.unknowns);
    warnings.push(...r.data.warnings);
    const byKey = new Map(r.data.sections.map((s) => [s.key, s]));
    const inputsText = prompt;
    sections = SECTION_KEYS.map((key) => {
      const s = byKey.get(key);
      const refProjects = s ? ids.resolveAll(s.projects) : [];
      const stage = refProjects.length ? maxStage(refProjects.map((id) => claimable.get(id) ?? null)) : minStage(projects.map((p) => claimable.get(p.id) ?? null));
      let content = s?.content ?? "";
      const contact = stripUnseenContactDetails(content, inputsText);
      if (contact.removed.length) warnings.push(`${SECTION_TITLE[key]}: removed contact details/links not in your project records`);
      const staged = stripStageClaims(contact.text, stage);
      for (const rm of staged.removed) warnings.push(`${SECTION_TITLE[key]}: removed a claim beyond the project's status (${stage ?? "unknown"}): "${rm}"`);
      content = staged.text;
      if (key === "outcome") content = ensureOutcomeStated(content, hasMeasured);
      if (!content.trim()) {
        content = `[add ${SECTION_TITLE[key].toLowerCase()}]`;
        unknowns.push(`${SECTION_TITLE[key]} was not generated.`);
      }
      return { key, title: SECTION_TITLE[key], content, sourceIds: [], evidenceIds: s ? uniq(ids.resolveAll(s.evidence)) : [], isHypothetical: false };
    });
  }

  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.artifacts)
    .values({
      id,
      userId,
      type: input.type,
      jobId: null,
      projectIds: input.projectIds,
      title,
      subject: projects.map((p) => p.name).join(", "),
      sections,
      sensitiveTerms: defaultTerms(userId, projects),
      redactionApproved: false,
      inputVersion: { projectIds: input.projectIds, evidenceIds: projEvidence.map((e) => e.id), claimableStages: Object.fromEntries(claimable), mode: input.mode },
      assumptions: [],
      unknowns: uniq(unknowns),
      warnings: uniq(warnings),
      version: 1,
      parentId: null,
      model,
      promptVersion,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "portfolio.generate", "artifact", id, { type: input.type, mode: input.mode, projects: input.projectIds.length });
  return { ...getArtifactDetail(userId, id), isFixture };
}

/** Edits create a new version; the redaction approval must be given again for the new text. */
export function reviseArtifact(userId: string, id: string, input: { title?: string | null; sections: { key: string; content: string }[] }) {
  const base = getPortfolioArtifact(userId, id);
  const db = getDb();
  const root = rootIdOf(base);
  const max = db
    .select({ v: schema.artifacts.version })
    .from(schema.artifacts)
    .where(and(eq(schema.artifacts.userId, userId), or(eq(schema.artifacts.id, root), eq(schema.artifacts.parentId, root))))
    .all()
    .reduce((m, r) => Math.max(m, r.v), 0);
  const claim = (base.inputVersion?.claimableStages ?? {}) as Record<string, ProjectStatus | null>;
  const stage = maxStage(base.projectIds.map((p) => claim[p] ?? null));
  const warnings: string[] = [];
  const sections = base.sections.map((s) => {
    const edit = input.sections.find((e) => e.key === s.key);
    const content = edit ? edit.content : s.content;
    if (edit) {
      for (const sentence of splitSentences(content)) if (exceedsClaimableStage(sentence, stage)) warnings.push(`${s.title}: "${sentence.trim()}" claims more than the project status (${stage ?? "unknown"}) supports — please check.`);
    }
    return { ...s, content };
  });
  const now = nowIso();
  const newRowId = newId();
  db.insert(schema.artifacts)
    .values({
      ...base,
      id: newRowId,
      title: input.title?.trim() || base.title,
      sections,
      warnings,
      redactionApproved: false,
      version: max + 1,
      parentId: root,
      stale: false,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "portfolio.revise", "artifact", newRowId, { version: max + 1 });
  return getArtifactDetail(userId, newRowId);
}

export function setSensitiveTerms(userId: string, id: string, terms: string[]) {
  const a = getPortfolioArtifact(userId, id);
  getDb()
    .update(schema.artifacts)
    .set({ sensitiveTerms: normalizeTerms(terms), redactionApproved: false, updatedAt: nowIso() })
    .where(eq(schema.artifacts.id, a.id))
    .run();
  return getArtifactDetail(userId, a.id);
}

export function approveRedaction(userId: string, id: string, approved: boolean) {
  const a = getPortfolioArtifact(userId, id);
  getDb()
    .update(schema.artifacts)
    .set({ redactionApproved: approved, inputVersion: { ...a.inputVersion, approvedTerms: approved ? a.sensitiveTerms : null, redactionApprovedAt: approved ? nowIso() : null }, updatedAt: nowIso() })
    .where(eq(schema.artifacts.id, a.id))
    .run();
  audit(userId, approved ? "portfolio.redaction_approved" : "portfolio.redaction_revoked", "artifact", a.id, { terms: a.sensitiveTerms.length });
  return getArtifactDetail(userId, a.id);
}

export const EXPORT_FORMATS = ["md", "docx", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Export is blocked until the redacted version is approved; exported text always has redactions applied. */
export async function exportArtifact(userId: string, id: string, format: ExportFormat): Promise<{ buf: Buffer; filename: string; mime: string }> {
  const a = getPortfolioArtifact(userId, id);
  if (!a.redactionApproved) throw conflict("Review the confidentiality redaction preview and approve it before exporting.");
  const base = `${a.type}_v${a.version}`;
  if (format === "md") return { buf: renderMarkdown(a, a.sensitiveTerms), filename: `${base}.md`, mime: "text/markdown; charset=utf-8" };
  if (format === "docx") return { buf: await renderDocx(a, a.sensitiveTerms), filename: `${base}.docx`, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  return { buf: await renderPdf(a, a.sensitiveTerms), filename: `${base}.pdf`, mime: "application/pdf" };
}

export function deletePortfolioFamily(userId: string, id: string) {
  const a = getPortfolioArtifact(userId, id);
  const root = rootIdOf(a);
  const res = getDb()
    .delete(schema.artifacts)
    .where(and(eq(schema.artifacts.userId, userId), or(eq(schema.artifacts.id, root), eq(schema.artifacts.parentId, root))))
    .run();
  audit(userId, "portfolio.delete", "artifact", root, {});
  return { deleted: res.changes };
}
