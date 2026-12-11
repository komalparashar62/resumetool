import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import type { ArtifactSection } from "../../db/schema";
import { newId, nowIso, uniq } from "../../util";
import { badRequest } from "../../errors";
import { audit } from "../../audit";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { IdMap, loadApprovedContext, formatContextForPrompt } from "../context";
import { getOwned } from "../ownership";
import { stripUnseenContactDetails, guardUnsupportedFacts } from "../../outreach/checks";
import { stripStageClaims } from "../../portfolio/sections";
import { maxClaimableStage, stageIndex, STAGE_ORDER } from "../../profile/rules";

export const PROMPT_VERSION = "linkedin_optimise@1";
type Artifact = typeof schema.artifacts.$inferSelect;

const Out = z.object({
  headlines: z.array(z.string()),
  about: z.object({ content: z.string(), evidence: z.array(z.string()) }),
  experiences: z.array(z.object({ experience: z.string(), content: z.string(), evidence: z.array(z.string()) })),
  unknowns: z.array(z.string()),
});

export function listLinkedIn(userId: string) {
  return getDb()
    .select()
    .from(schema.artifacts)
    .where(and(eq(schema.artifacts.userId, userId), eq(schema.artifacts.type, "linkedin")))
    .orderBy(desc(schema.artifacts.version))
    .all();
}

function nextVersion(userId: string): number {
  return listLinkedIn(userId).reduce((m, a) => Math.max(m, a.version), 0) + 1;
}

function getLinkedIn(userId: string, id: string): Artifact {
  const a = getOwned(schema.artifacts, id, userId, "LinkedIn draft");
  if (a.type !== "linkedin") throw badRequest("Not a LinkedIn draft");
  return a;
}

export function getLinkedInDetail(userId: string, id: string) {
  const a = getLinkedIn(userId, id);
  const evIds = uniq(a.sections.flatMap((s) => s.evidenceIds));
  const evidence = evIds.length
    ? getDb().select({ id: schema.evidence.id, claim: schema.evidence.claim, status: schema.evidence.status }).from(schema.evidence).where(and(eq(schema.evidence.userId, userId), inArray(schema.evidence.id, evIds))).all()
    : [];
  return { artifact: a, evidence };
}

/** Generate headline options, an About draft and per-experience drafts from APPROVED facts only. Never posts anything. */
export async function generateLinkedIn(userId: string, input: { targetRole?: string | null; tone?: string | null; headlineCount?: number | null }) {
  const ctx = loadApprovedContext(userId);
  if (!ctx.experiences.length && !ctx.evidence.length) throw badRequest("Approve at least one experience or evidence item in your Career profile first.");
  const ids = new IdMap();
  const facts = formatContextForPrompt(ctx, ids);
  const experienceAliases = ctx.experiences.map((e) => ids.alias(e.id, "EX"));
  const evidenceAliases = ctx.evidence.map((e) => ids.alias(e.id, "EV"));
  const evidenceByExperience: Record<string, string[]> = {};
  for (const e of ctx.experiences) {
    const projIds = ctx.projects.filter((p) => p.experienceId === e.id).map((p) => p.id);
    evidenceByExperience[ids.alias(e.id, "EX")] = ctx.evidence.filter((ev) => (ev.parentType === "experience" && ev.parentId === e.id) || (ev.parentType === "project" && ev.parentId && projIds.includes(ev.parentId))).map((ev) => ids.alias(ev.id, "EV"));
  }
  const targetRoles = input.targetRole?.trim() ? [input.targetRole.trim()] : (ctx.prefs?.targetRoles ?? []);
  const prompt = [
    facts,
    `TARGET ROLES: ${targetRoles.join(", ") || "(not set)"}`,
    `TONE: ${input.tone || "professional"}`,
    `HEADLINE OPTIONS: ${Math.min(5, Math.max(2, input.headlineCount ?? 3))} (max 220 characters each)`,
    ctx.profile?.headline ? untrusted("current_headline", ctx.profile.headline) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const r = await runStructured(
    userId,
    {
      workflow: "linkedin_optimise",
      schemaName: "linkedin_optimise",
      system: system(
        "Draft LinkedIn profile text: headline options, an About section (first person, 120-250 words) and one draft per approved experience (reference it by its EX alias). Use only the approved facts; cite evidence aliases (EV…) for each claim. Keep actual job titles and employers. Never claim a project stage beyond its status. No contact details, URLs, salary or visa information. Missing information goes under unknowns.",
      ),
      prompt,
      schema: Out,
      fixtureInput: { experienceAliases, evidenceAliases, evidenceByExperience, targetRole: targetRoles[0] ?? null },
    },
    {
      promptVersion: PROMPT_VERSION,
      inputRefs: { experienceIds: ctx.experiences.map((e) => e.id), evidenceIds: ctx.evidence.map((e) => e.id) },
      validate: (d: z.infer<typeof Out>) => [
        ...ids.unknown(d.about.evidence, "EV").map((a) => `unknown evidence id ${a}`),
        ...d.experiences.flatMap((x) => [...ids.unknown([x.experience], "EX").map((a) => `unknown experience id ${a}`), ...ids.unknown(x.evidence, "EV").map((a) => `unknown evidence id ${a}`)]),
        ...(d.headlines.length ? [] : ["at least one headline option is required"]),
      ],
    },
  );
  const warnings: string[] = [];
  const clean = (label: string, text: string, stage: ReturnType<typeof maxClaimableStage> | "skip" = "skip") => {
    const c = stripUnseenContactDetails(text, prompt);
    if (c.removed.length) warnings.push(`${label}: removed contact details/links not in your profile facts`);
    const g = guardUnsupportedFacts(c.text);
    if (g.replaced.length) warnings.push(`${label}: replaced salary/visa/notice statements with placeholders`);
    if (stage === "skip") return g.text;
    const s = stripStageClaims(g.text, stage);
    for (const rm of s.removed) warnings.push(`${label}: removed a claim beyond the project status: "${rm}"`);
    return s.text;
  };
  const sections: ArtifactSection[] = [];
  r.data.headlines.slice(0, 5).forEach((h, i) => sections.push({ key: `headline_${i + 1}`, title: `Headline option ${i + 1}`, content: clean(`Headline ${i + 1}`, h.trim()), sourceIds: [], evidenceIds: [], isHypothetical: false }));
  sections.push({ key: "about", title: "About", content: clean("About", r.data.about.content), sourceIds: [], evidenceIds: uniq(ids.resolveAll(r.data.about.evidence)), isHypothetical: false });
  for (const x of r.data.experiences) {
    const expId = ids.resolve(x.experience);
    const exp = ctx.experiences.find((e) => e.id === expId);
    if (!exp) continue;
    const projs = ctx.projects.filter((p) => p.experienceId === exp.id);
    const stages = projs.map((p) => stageIndex(maxClaimableStage(p.projectStatus, ctx.evidence.filter((e) => e.parentType === "project" && e.parentId === p.id))));
    const stage = projs.length ? (Math.max(...stages) >= 0 ? STAGE_ORDER[Math.max(...stages)] : null) : "skip";
    sections.push({ key: `experience_${exp.id}`, title: `${exp.title} — ${exp.employer}`, content: clean(`${exp.title} — ${exp.employer}`, x.content, stage), sourceIds: [], evidenceIds: uniq(ids.resolveAll(x.evidence)), isHypothetical: false });
  }
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.artifacts)
    .values({
      id,
      userId,
      type: "linkedin",
      title: `LinkedIn profile draft${targetRoles[0] ? ` — ${targetRoles[0]}` : ""}`,
      subject: targetRoles[0] ?? null,
      sections,
      inputVersion: { experienceIds: ctx.experiences.map((e) => e.id), evidenceIds: ctx.evidence.map((e) => e.id), targetRoles },
      unknowns: r.data.unknowns,
      warnings,
      version: nextVersion(userId),
      parentId: null,
      model: r.model,
      promptVersion: r.promptVersion,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "linkedin.generate", "artifact", id, { sections: sections.length });
  return { ...getLinkedInDetail(userId, id), isFixture: r.isFixture };
}

/** Manual path (no AI provider): a draft prefilled only from approved profile data, with explicit prompts where empty. */
export function createManualLinkedIn(userId: string, input: { targetRole?: string | null }) {
  const ctx = loadApprovedContext(userId);
  const sections: ArtifactSection[] = [
    { key: "headline_1", title: "Headline option 1", content: ctx.profile?.headline?.trim() || "[add headline]", sourceIds: [], evidenceIds: [], isHypothetical: false },
    { key: "about", title: "About", content: ctx.profile?.summary?.trim() || "[add About text]", sourceIds: [], evidenceIds: [], isHypothetical: false },
    ...ctx.experiences.map((e) => ({
      key: `experience_${e.id}`,
      title: `${e.title} — ${e.employer}`,
      content: e.description?.trim() || "[add a description using your approved evidence]",
      sourceIds: [],
      evidenceIds: ctx.evidence.filter((ev) => ev.parentType === "experience" && ev.parentId === e.id).map((ev) => ev.id),
      isHypothetical: false,
    })),
  ];
  const now = nowIso();
  const id = newId();
  const role = input.targetRole?.trim() || null;
  getDb()
    .insert(schema.artifacts)
    .values({ id, userId, type: "linkedin", title: `LinkedIn profile draft (manual)${role ? ` — ${role}` : ""}`, subject: role, sections, inputVersion: { manual: true }, version: nextVersion(userId), model: null, promptVersion: "manual", createdAt: now, updatedAt: now })
    .run();
  audit(userId, "linkedin.create_manual", "artifact", id, {});
  return getLinkedInDetail(userId, id);
}

/** Edits are saved as a new version; earlier versions stay available. */
export function reviseLinkedIn(userId: string, id: string, input: { sections: { key: string; content: string }[] }) {
  const base = getLinkedIn(userId, id);
  const sections = base.sections.map((s) => {
    const e = input.sections.find((x) => x.key === s.key);
    return e ? { ...s, content: e.content } : s;
  });
  const now = nowIso();
  const newRowId = newId();
  getDb()
    .insert(schema.artifacts)
    .values({ ...base, id: newRowId, sections, warnings: [], version: nextVersion(userId), parentId: base.id, stale: false, createdAt: now, updatedAt: now })
    .run();
  audit(userId, "linkedin.revise", "artifact", newRowId, {});
  return getLinkedInDetail(userId, newRowId);
}

export function deleteLinkedIn(userId: string, id: string) {
  const a = getLinkedIn(userId, id);
  getDb().delete(schema.artifacts).where(and(eq(schema.artifacts.id, a.id), eq(schema.artifacts.userId, userId))).run();
  return { ok: true };
}
