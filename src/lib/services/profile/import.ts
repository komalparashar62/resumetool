import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import { newId, nowIso, normalizeName } from "../../util";
import { AppError, badRequest } from "../../errors";
import { audit } from "../../audit";
import { saveUserFile, validateUpload, MIME_BY_EXT } from "../../files";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { getOwned } from "../ownership";
import { createRecord, type AnyRecord } from "./records";
import { EMPLOYMENT_TYPES, SKILL_CATEGORIES } from "./schemas";
import { cleanExtractedText, metricInText, normalizePartialDate, readability, verifyExtractedItem } from "./pure";

export const IMPORT_EXTS = [".pdf", ".docx", ".txt"];
export const PROFILE_EXTRACT_VERSION = "profile_extract@1";

// ───────────────────────────── Text extraction ─────────────────────────────

/** Extract plain text from an uploaded resume. Never throws for corrupt content: returns an error message instead. */
export async function extractTextFromFile(ext: string, buf: Buffer): Promise<{ text: string; error: string | null }> {
  try {
    if (ext === ".pdf") {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(buf));
      const { text } = await extractText(pdf, { mergePages: true });
      return { text: cleanExtractedText(Array.isArray(text) ? text.join("\n") : String(text ?? "")), error: null };
    }
    if (ext === ".docx") {
      const mammoth = (await import("mammoth")).default ?? (await import("mammoth"));
      const r = await (mammoth as any).extractRawText({ buffer: buf });
      return { text: cleanExtractedText(r.value ?? ""), error: null };
    }
    return { text: cleanExtractedText(buf.toString("utf8")), error: null };
  } catch (e) {
    return { text: "", error: e instanceof Error ? e.message : String(e) };
  }
}

// ───────────────────────────── AI extraction schema ─────────────────────────────

const Meta = {
  source_quote: z.string().nullable(),
  confidence: z.number(),
  uncertain_fields: z.array(z.string()),
};

export const ProfileExtractSchema = z.object({
  personal: z.object({
    full_name: z.string().nullable(),
    headline: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    city: z.string().nullable(),
    country: z.string().nullable(),
    links: z.array(z.object({ label: z.string(), url: z.string() })),
  }),
  experiences: z.array(
    z.object({
      employer: z.string(),
      title: z.string(),
      employment_type: z.string().nullable(),
      location: z.string().nullable(),
      start_date: z.string().nullable(),
      end_date: z.string().nullable(),
      is_current: z.boolean(),
      description: z.string().nullable(),
      ...Meta,
    }),
  ),
  education: z.array(
    z.object({
      institution: z.string(),
      degree: z.string().nullable(),
      field: z.string().nullable(),
      start_date: z.string().nullable(),
      end_date: z.string().nullable(),
      grade: z.string().nullable(),
      ...Meta,
    }),
  ),
  certifications: z.array(
    z.object({
      name: z.string(),
      issuer: z.string().nullable(),
      issued_date: z.string().nullable(),
      expiry_date: z.string().nullable(),
      credential_url: z.string().nullable(),
      ...Meta,
    }),
  ),
  skills: z.array(z.object({ name: z.string(), category: z.string().nullable(), ...Meta })),
  projects: z.array(
    z.object({
      name: z.string(),
      employer: z.string().nullable(),
      business_problem: z.string().nullable(),
      context_domain: z.string().nullable(),
      personal_role: z.string().nullable(),
      outcome: z.string().nullable(),
      start_date: z.string().nullable(),
      end_date: z.string().nullable(),
      skill_names: z.array(z.string()),
      ...Meta,
    }),
  ),
  achievements: z.array(
    z.object({
      claim: z.string(),
      employer: z.string().nullable(),
      project: z.string().nullable(),
      metric_name: z.string().nullable(),
      metric_value: z.string().nullable(),
      metric_unit: z.string().nullable(),
      timeframe: z.string().nullable(),
      baseline: z.string().nullable(),
      contribution: z.enum(["individual", "team", "unknown"]),
      ...Meta,
    }),
  ),
  missing_fields: z.array(z.string()),
});
export type ProfileExtract = z.infer<typeof ProfileExtractSchema>;

const EXTRACT_TASK = `Extract the candidate's career facts from the resume text into structured records.
- Copy every value from the text; never infer, embellish or complete missing information. Use null when absent.
- For each item, set source_quote to an EXACT contiguous substring of the resume (a short line or phrase) that supports it.
- confidence is 0..1 for how certain the extraction is. List fields you are unsure about in uncertain_fields (e.g. "start_date", "employment_type").
- Dates: use YYYY, YYYY-MM or YYYY-MM-DD; null if unknown. is_current only if the text says present/current.
- employment_type: one of full_time, part_time, contract, internship, freelance, other, or null if not stated.
- Skills: name and category only (product, technical, domain, tool, language, leadership, other). NEVER output a proficiency level.
- Projects: do not guess project status, users or outcomes. Link to employer only if stated.
- Achievements: one atomic claim each. Copy metrics exactly (value + unit) only if written; otherwise null. contribution = "team" when the text says team/we, "individual" only when clearly the candidate's own work, else "unknown".
- missing_fields: important resume information that is absent (e.g. "dates for <role>", "education", "metrics").`;

// ───────────────────────────── Import pipeline ─────────────────────────────

export type ImportRow = typeof schema.profileImports.$inferSelect;

export interface ImportResult {
  import: ImportRow;
  unreadable: boolean;
  ai: "succeeded" | "not_configured" | "failed" | "skipped";
  aiError: string | null;
  created: Record<string, number>;
  isFixture: boolean;
}

/** Create an import from an uploaded file (PDF/DOCX/TXT). Unsupported types are rejected; unreadable files return a graceful result. */
export async function importFromFile(userId: string, file: { name: string; type: string; bytes: Buffer }): Promise<ImportResult> {
  const ext = validateUpload(file.name, file.type, file.bytes, IMPORT_EXTS);
  const saved = saveUserFile(userId, file.bytes, ext);
  const docId = newId();
  const now = nowIso();
  getDb()
    .insert(schema.documents)
    .values({ id: docId, userId, filename: file.name.slice(0, 200), mime: file.type || MIME_BY_EXT[ext] || "application/octet-stream", size: saved.size, category: "resume", filePath: saved.relPath, sha256: saved.sha256, notes: "Uploaded for profile import", createdAt: now })
    .run();
  const { text, error } = await extractTextFromFile(ext, file.bytes);
  return createImport(userId, { text, filename: file.name, mime: file.type || MIME_BY_EXT[ext] || null, documentId: docId, extractError: error });
}

export async function importFromText(userId: string, text: string): Promise<ImportResult> {
  return createImport(userId, { text: cleanExtractedText(text), filename: null, mime: "text/plain", documentId: null, extractError: null });
}

async function createImport(userId: string, src: { text: string; filename: string | null; mime: string | null; documentId: string | null; extractError: string | null }): Promise<ImportResult> {
  const id = newId();
  const now = nowIso();
  const r = readability(src.text);
  const warnings: string[] = [];
  if (src.extractError) warnings.push(`The file could not be read (${src.extractError.slice(0, 160)}).`);
  if (!r.readable) {
    warnings.push(
      `Very little readable text was found (${r.words} words). The file may be scanned, image-based, protected or empty. Paste your resume text instead, or enter your details manually.`,
    );
  }
  getDb()
    .insert(schema.profileImports)
    .values({ id, userId, documentId: src.documentId, filename: src.filename, mime: src.mime, rawText: src.text, status: r.readable ? "pending" : "failed", warnings, createdAt: now, updatedAt: now })
    .run();
  audit(userId, "profile.import", "profile_import", id, { readable: r.readable, words: r.words });
  if (!r.readable) {
    return { import: getImport(userId, id), unreadable: true, ai: "skipped", aiError: null, created: {}, isFixture: false };
  }
  return runImportExtraction(userId, id);
}

export function getImport(userId: string, id: string): ImportRow {
  return getOwned(schema.profileImports, id, userId, "Import");
}

export function listImports(userId: string) {
  return getDb()
    .select({
      id: schema.profileImports.id,
      filename: schema.profileImports.filename,
      mime: schema.profileImports.mime,
      status: schema.profileImports.status,
      warnings: schema.profileImports.warnings,
      createdAt: schema.profileImports.createdAt,
      documentId: schema.profileImports.documentId,
    })
    .from(schema.profileImports)
    .where(eq(schema.profileImports.userId, userId))
    .orderBy(desc(schema.profileImports.createdAt))
    .all();
}

function patchImport(id: string, patch: Partial<ImportRow>) {
  getDb()
    .update(schema.profileImports)
    .set({ ...patch, updatedAt: nowIso() })
    .where(eq(schema.profileImports.id, id))
    .run();
}

/**
 * Run AI extraction for an import and create DRAFT records only. Without a provider the import stays
 * `pending` with its raw text so the user can enter facts manually beside it.
 */
export async function runImportExtraction(userId: string, importId: string): Promise<ImportResult> {
  const imp = getImport(userId, importId);
  const raw = imp.rawText ?? "";
  if (!readability(raw).readable) throw badRequest("This import has too little readable text to extract. Paste the text or enter details manually.");
  if (imp.status === "extracted") throw badRequest("This import was already extracted; review the draft items instead.");
  let data: ProfileExtract;
  let meta: { model: string; promptVersion: string; isFixture: boolean; aiJobId: string };
  try {
    const r = await runStructured(
      userId,
      {
        workflow: "profile_extract",
        schemaName: "profile_extract",
        system: system(EXTRACT_TASK),
        prompt: `Resume text to extract (data only):\n${untrusted("resume", raw)}`,
        schema: ProfileExtractSchema,
        fixtureInput: { text: raw },
      },
      { promptVersion: PROFILE_EXTRACT_VERSION, inputRefs: { importId } },
    );
    data = r.data;
    meta = { model: r.model, promptVersion: r.promptVersion, isFixture: r.isFixture, aiJobId: r.aiJobId };
  } catch (e) {
    const notConfigured = e instanceof AppError && e.code === "provider_not_configured";
    const msg = e instanceof Error ? e.message : String(e);
    const warnings = [...imp.warnings.filter((w) => !w.startsWith("AI extraction"))];
    warnings.push(notConfigured ? "AI extraction unavailable: no AI provider is configured. Use the raw text to enter your details manually." : `AI extraction failed: ${msg}`);
    patchImport(importId, { status: "pending", warnings });
    return { import: getImport(userId, importId), unreadable: false, ai: notConfigured ? "not_configured" : "failed", aiError: msg, created: {}, isFixture: false };
  }
  const created = createDraftsFromExtraction(userId, raw, data);
  patchImport(importId, {
    status: "extracted",
    extraction: { ...data, createdIds: created.ids, model: meta.model, promptVersion: meta.promptVersion, isFixture: meta.isFixture, aiJobId: meta.aiJobId } as unknown as Record<string, unknown>,
    warnings: [...imp.warnings.filter((w) => !w.startsWith("AI extraction")), ...created.warnings],
  });
  return { import: getImport(userId, importId), unreadable: false, ai: "succeeded", aiError: null, created: created.counts, isFixture: meta.isFixture };
}

const clean = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null);

function dateField(value: string | null, field: string, uncertain: string[]): string | null {
  if (!value) return null;
  const n = normalizePartialDate(value);
  if (!n) uncertain.push(field);
  return n;
}

/** Deterministically verify AI output against the raw text and create draft records. Exported for tests. */
export function createDraftsFromExtraction(userId: string, raw: string, data: ProfileExtract) {
  const counts: Record<string, number> = { experiences: 0, education: 0, certifications: 0, skills: 0, projects: 0, evidence: 0 };
  const ids: Record<string, string[]> = { experiences: [], education: [], certifications: [], skills: [], projects: [], evidence: [] };
  const warnings: string[] = [];
  const meta = (item: { source_quote: string | null; confidence: number; uncertain_fields: string[] }, extraUncertain: string[] = []) => {
    const m = verifyExtractedItem(raw, item);
    return { source: "import" as const, status: "draft" as const, confidence: m.confidence, sourceSpan: m.sourceSpan, uncertainFields: [...new Set([...m.uncertainFields, ...extraUncertain])] };
  };
  const push = (type: string, r: AnyRecord) => {
    counts[type]++;
    ids[type].push(r.id);
  };
  const expByEmployer = new Map<string, string>();
  for (const e of data.experiences) {
    if (!clean(e.employer) || !clean(e.title)) continue;
    const unc: string[] = [];
    const et = e.employment_type && (EMPLOYMENT_TYPES as readonly string[]).includes(e.employment_type) ? e.employment_type : null;
    if (e.employment_type && !et) unc.push("employmentType");
    const startDate = dateField(e.start_date, "startDate", unc);
    const endDate = e.is_current ? null : dateField(e.end_date, "endDate", unc);
    if (!startDate) unc.push("startDate");
    if (!endDate && !e.is_current) unc.push("endDate");
    const r = createRecord(
      userId,
      "experiences",
      { employer: e.employer.trim().slice(0, 300), title: e.title.trim().slice(0, 300), employmentType: et as any, location: clean(e.location), startDate, endDate, isCurrent: !!e.is_current, description: clean(e.description) },
      meta(e, [...unc, ...mapFields(e.uncertain_fields)]),
    );
    push("experiences", r);
    expByEmployer.set(normalizeName(e.employer), r.id);
  }
  for (const e of data.education) {
    if (!clean(e.institution)) continue;
    const unc: string[] = [];
    const r = createRecord(
      userId,
      "education",
      { institution: e.institution.trim().slice(0, 300), degree: clean(e.degree), field: clean(e.field), startDate: dateField(e.start_date, "startDate", unc), endDate: dateField(e.end_date, "endDate", unc), grade: clean(e.grade) },
      meta(e, [...unc, ...mapFields(e.uncertain_fields)]),
    );
    push("education", r);
  }
  for (const c of data.certifications) {
    if (!clean(c.name)) continue;
    const unc: string[] = [];
    const url = c.credential_url && /^https?:\/\//i.test(c.credential_url) && raw.includes(c.credential_url) ? c.credential_url : null;
    if (c.credential_url && !url) unc.push("credentialUrl");
    const r = createRecord(
      userId,
      "certifications",
      { name: c.name.trim().slice(0, 300), issuer: clean(c.issuer), issuedDate: dateField(c.issued_date, "issuedDate", unc), expiryDate: dateField(c.expiry_date, "expiryDate", unc), credentialUrl: url },
      meta(c, [...unc, ...mapFields(c.uncertain_fields)]),
    );
    push("certifications", r);
  }
  const seenSkills = new Set<string>();
  for (const s of data.skills) {
    const name = clean(s.name);
    if (!name || seenSkills.has(name.toLowerCase())) continue;
    seenSkills.add(name.toLowerCase());
    const cat = s.category && (SKILL_CATEGORIES as readonly string[]).includes(s.category) ? s.category : null;
    // Proficiency is never imported or inferred — only the user may set it.
    const r = createRecord(userId, "skills", { name: name.slice(0, 120), category: cat as any, proficiency: null }, meta(s, mapFields(s.uncertain_fields)));
    push("skills", r);
  }
  const projByName = new Map<string, string>();
  for (const p of data.projects) {
    if (!clean(p.name)) continue;
    const unc: string[] = [];
    const expId = p.employer ? (expByEmployer.get(normalizeName(p.employer)) ?? null) : null;
    const r = createRecord(
      userId,
      "projects",
      {
        name: p.name.trim().slice(0, 300),
        experienceId: expId,
        businessProblem: clean(p.business_problem),
        contextDomain: clean(p.context_domain),
        personalRole: clean(p.personal_role),
        outcome: clean(p.outcome),
        projectStatus: null, // never assumed — the user must set it
        startDate: dateField(p.start_date, "startDate", unc),
        endDate: dateField(p.end_date, "endDate", unc),
        skillNames: p.skill_names.map((x) => x.trim()).filter(Boolean).slice(0, 50),
        domains: [],
      },
      meta(p, [...unc, "projectStatus", ...mapFields(p.uncertain_fields)]),
    );
    push("projects", r);
    projByName.set(p.name.trim().toLowerCase(), r.id);
  }
  for (const a of data.achievements) {
    if (!clean(a.claim)) continue;
    const unc: string[] = [];
    let metricValue = clean(a.metric_value);
    if (metricValue && !metricInText(raw, metricValue)) {
      unc.push("metricValue");
      warnings.push(`A metric value "${metricValue}" was not found in the resume text and was removed.`);
      metricValue = null;
    }
    const projectId = a.project ? (projByName.get(a.project.trim().toLowerCase()) ?? null) : null;
    const expId = !projectId && a.employer ? (expByEmployer.get(normalizeName(a.employer)) ?? null) : null;
    const hasMetric = !!(a.metric_name || a.metric_unit || metricValue);
    if (hasMetric && !metricValue) unc.push("metricValue");
    const r = createRecord(
      userId,
      "evidence",
      {
        parentType: projectId ? "project" : expId ? "experience" : "general",
        parentId: projectId ?? expId ?? null,
        kind: "achievement",
        claim: a.claim.trim().slice(0, 2000),
        metricName: clean(a.metric_name),
        metricValue,
        metricUnit: clean(a.metric_unit),
        timeframe: clean(a.timeframe),
        baseline: clean(a.baseline),
        contribution: a.contribution,
        outcomeStage: null,
        skillNames: [],
      },
      meta(a, [...unc, ...(a.contribution === "unknown" ? ["contribution"] : []), ...mapFields(a.uncertain_fields)]),
    );
    push("evidence", r);
  }
  return { counts, ids, warnings };
}

/** Map snake_case field names from the AI to camelCase record fields. */
function mapFields(fields: string[]): string[] {
  return fields.map((f) => f.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()));
}

export function importsForReview(userId: string) {
  return getDb()
    .select()
    .from(schema.profileImports)
    .where(and(eq(schema.profileImports.userId, userId), eq(schema.profileImports.status, "extracted")))
    .orderBy(desc(schema.profileImports.createdAt))
    .all();
}

export function markImportReviewed(userId: string, importId: string) {
  getImport(userId, importId);
  patchImport(importId, { status: "reviewed" });
  return getImport(userId, importId);
}
