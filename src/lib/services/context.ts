import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../util";

/**
 * Short aliases for record IDs in prompts (EV1, EX2, PR3, R4 ...). The AI references aliases;
 * we validate them and map back to real IDs. Unknown aliases are rejected as invalid output.
 */
export class IdMap {
  private toAlias = new Map<string, string>();
  private toId = new Map<string, string>();
  private counters = new Map<string, number>();

  alias(id: string, prefix: string): string {
    const existing = this.toAlias.get(id);
    if (existing) return existing;
    const n = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, n);
    const a = `${prefix}${n}`;
    this.toAlias.set(id, a);
    this.toId.set(a, id);
    return a;
  }
  resolve(alias: string): string | null {
    return this.toId.get(alias.trim()) ?? null;
  }
  has(alias: string, prefix?: string): boolean {
    const a = alias.trim();
    return this.toId.has(a) && (!prefix || a.startsWith(prefix));
  }
  /** Map aliases to IDs, dropping unknown ones. */
  resolveAll(aliases: string[]): string[] {
    return aliases.map((a) => this.resolve(a)).filter((x): x is string => !!x);
  }
  /** Return the aliases that are not known (for validation error messages). */
  unknown(aliases: string[], prefix?: string): string[] {
    return aliases.filter((a) => !this.has(a, prefix));
  }
  aliasOf(id: string): string | null {
    return this.toAlias.get(id) ?? null;
  }
}

export type ApprovedContext = ReturnType<typeof loadApprovedContext>;

/**
 * Load only APPROVED career facts for AI use (never drafts, rejected or archived items),
 * plus non-sensitive preferences. Contact details are excluded; resumes assemble contact info deterministically.
 */
export function loadApprovedContext(userId: string) {
  const db = getDb();
  const approved = <T extends { userId: any; status: any }>(t: T) => and(eq(t.userId, userId), eq(t.status, "approved"));
  const experiences = db.select().from(schema.experiences).where(approved(schema.experiences)).all();
  const projects = db.select().from(schema.projects).where(approved(schema.projects)).all();
  const evidence = db
    .select()
    .from(schema.evidence)
    .where(approved(schema.evidence))
    .all()
    .filter((e) => !e.invalidatedReason);
  const skills = db.select().from(schema.skills).where(approved(schema.skills)).all();
  const education = db.select().from(schema.education).where(approved(schema.education)).all();
  const certifications = db.select().from(schema.certifications).where(approved(schema.certifications)).all();
  const stories = db.select().from(schema.stories).where(approved(schema.stories)).all();
  const profile = db.select().from(schema.profiles).where(eq(schema.profiles.userId, userId)).get();
  const prefs = db.select().from(schema.preferences).where(eq(schema.preferences.userId, userId)).get();
  return { experiences, projects, evidence, skills, education, certifications, stories, profile, prefs };
}

/**
 * Render approved facts as compact prompt text with aliases. Register aliases in `ids`:
 * EX = experience, PR = project, EV = evidence, SK = skill, ED = education, CE = certification, ST = story.
 */
export function formatContextForPrompt(ctx: ApprovedContext, ids: IdMap, opts: { includeStories?: boolean; includeConfidential?: boolean } = {}): string {
  const lines: string[] = [];
  lines.push("APPROVED CAREER FACTS (only these may be used as facts):");
  if (ctx.profile?.headline) lines.push(`Headline: ${ctx.profile.headline}`);
  lines.push("\nEXPERIENCE:");
  for (const e of ctx.experiences) {
    lines.push(`[${ids.alias(e.id, "EX")}] ${e.title} at ${e.employer} (${e.startDate ?? "start unknown"} – ${e.isCurrent ? "present" : (e.endDate ?? "end unknown")})${e.employmentType ? `, ${e.employmentType}` : ""}${e.location ? `, ${e.location}` : ""}${e.description ? ` — ${e.description}` : ""}`);
  }
  lines.push("\nPROJECTS:");
  for (const p of ctx.projects) {
    if (p.confidentiality === "confidential" && !opts.includeConfidential) {
      lines.push(`[${ids.alias(p.id, "PR")}] (confidential project — name withheld) status=${p.projectStatus ?? "unknown"}; role: ${p.personalRole ?? "unknown"}`);
      continue;
    }
    const parts = [
      p.businessProblem && `problem: ${p.businessProblem}`,
      p.contextDomain && `domain: ${p.contextDomain}`,
      p.users && `users: ${p.users}`,
      p.scope && `scope: ${p.scope}`,
      p.personalRole && `personal role: ${p.personalRole}`,
      p.ownership && `ownership: ${p.ownership}`,
      p.decisions && `decisions: ${p.decisions}`,
      p.technicalInvolvement && `technical: ${p.technicalInvolvement}`,
      p.outcome && `outcome: ${p.outcome}`,
      p.skillNames.length ? `skills: ${p.skillNames.join(", ")}` : null,
    ].filter(Boolean);
    const exp = p.experienceId ? ids.aliasOf(p.experienceId) : null;
    lines.push(`[${ids.alias(p.id, "PR")}] ${p.name} — STATUS: ${p.projectStatus ?? "unknown"} (do not claim beyond this stage)${exp ? `; under ${exp}` : ""}; ${p.startDate ?? "?"}–${p.endDate ?? "?"}; ${parts.join("; ")}`);
  }
  lines.push("\nEVIDENCE (atomic approved claims):");
  for (const ev of ctx.evidence) {
    const parent = ev.parentId ? ids.aliasOf(ev.parentId) : null;
    const metric = ev.metricValue ? ` metric: ${ev.metricName ?? ""} ${ev.metricValue}${ev.metricUnit ? " " + ev.metricUnit : ""}${ev.timeframe ? ` over ${ev.timeframe}` : ""}${ev.baseline ? ` (baseline ${ev.baseline})` : ""}.` : "";
    lines.push(`[${ids.alias(ev.id, "EV")}] (${ev.kind}; contribution: ${ev.contribution}${ev.outcomeStage ? `; stage: ${ev.outcomeStage}` : ""}${parent ? `; parent ${parent}` : ""}) ${ev.claim}${metric}`);
  }
  lines.push("\nSKILLS:");
  lines.push(ctx.skills.map((s) => `[${ids.alias(s.id, "SK")}] ${s.name}${s.proficiency ? ` (${s.proficiency}, user-stated)` : ""}`).join("; ") || "(none)");
  lines.push("\nEDUCATION:");
  for (const e of ctx.education) lines.push(`[${ids.alias(e.id, "ED")}] ${[e.degree, e.field].filter(Boolean).join(", ") || "Study"} — ${e.institution} (${e.startDate ?? "?"}–${e.endDate ?? "?"})`);
  lines.push("\nCERTIFICATIONS:");
  for (const c of ctx.certifications) lines.push(`[${ids.alias(c.id, "CE")}] ${c.name}${c.issuer ? ` — ${c.issuer}` : ""}${c.issuedDate ? ` (${c.issuedDate})` : ""}`);
  if (opts.includeStories) {
    lines.push("\nSTAR STORIES:");
    for (const s of ctx.stories) lines.push(`[${ids.alias(s.id, "ST")}] ${s.title}: S: ${s.situation ?? "-"} T: ${s.task ?? "-"} A: ${s.action ?? "-"} R: ${s.result ?? "(result not recorded)"}`);
  }
  return lines.join("\n");
}

/** Snapshot an evidence row as a new immutable revision. Call after create/update. */
export function recordEvidenceRevision(userId: string, ev: typeof schema.evidence.$inferSelect): string {
  const id = newId();
  getDb().insert(schema.evidenceRevisions).values({ id, userId, evidenceId: ev.id, revision: ev.revision, snapshot: ev as unknown as Record<string, unknown>, createdAt: nowIso() }).run();
  return id;
}

/** Latest revision IDs for the given evidence IDs (used to pin analyses/resumes to exact inputs). */
export function latestEvidenceRevisionIds(userId: string, evidenceIds: string[]): string[] {
  if (!evidenceIds.length) return [];
  const rows = getDb()
    .select()
    .from(schema.evidenceRevisions)
    .where(and(eq(schema.evidenceRevisions.userId, userId), inArray(schema.evidenceRevisions.evidenceId, evidenceIds)))
    .orderBy(desc(schema.evidenceRevisions.revision))
    .all();
  const seen = new Map<string, string>();
  for (const r of rows) if (!seen.has(r.evidenceId)) seen.set(r.evidenceId, r.id);
  return [...seen.values()];
}
