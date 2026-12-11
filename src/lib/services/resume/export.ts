import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import type { ResumeContent, LocaleRuleSet } from "../../db/schema";
import { getOwned } from "../ownership";
import { getUserSettings } from "../settings";
import { fileResponse, MIME_BY_EXT, readUserFile, saveUserFile } from "../../files";
import { AppError, badRequest } from "../../errors";
import { audit } from "../../audit";
import { newId, nowIso } from "../../util";
import { checkResumeContent, isBlockingWarning } from "../../resume/claims";
import { criticalFailures, runExtractionChecks } from "../../resume/checks";
import { buildExportFilename } from "../../resume/filename";
import type { ClaimReviewResult, FormatValidation, ResumeValidation, ResumeWarning } from "../../resume/types";
import { loadFacts } from "./facts";
import { extractDocxText, extractPdfText, renderDocx, renderPdf, renderTxt } from "./render";
import { ruleForVersion, type ResumeVersion } from "./versions";

export type ExportFormat = "pdf" | "docx" | "txt";

/** Render one format and run the independent extraction checks on the produced bytes. */
export async function renderAndCheck(content: ResumeContent, rules: LocaleRuleSet, format: ExportFormat, opts: { draft?: boolean; title?: string } = {}): Promise<{ buffer: Buffer; validation: FormatValidation }> {
  if (format === "pdf") {
    const r = await renderPdf(content, rules, opts);
    const ex = await extractPdfText(r.buffer);
    return { buffer: r.buffer, validation: runExtractionChecks({ format, content, extracted: ex.text, pageCount: ex.pageCount, rules, unsupportedGlyphs: r.unsupportedGlyphs, overflowTokens: r.overflowTokens }) };
  }
  if (format === "docx") {
    const buf = await renderDocx(content, rules, opts);
    const text = await extractDocxText(buf);
    return { buffer: buf, validation: runExtractionChecks({ format, content, extracted: text, pageCount: null, rules }) };
  }
  const buf = renderTxt(content);
  return { buffer: buf, validation: runExtractionChecks({ format, content, extracted: buf.toString("utf8"), pageCount: null, rules }) };
}

/** Blocking claims: deterministic unsupported/metric/stage findings plus AI-reviewed unsupported claims. */
export function blockingClaims(userId: string, v: ResumeVersion): ResumeWarning[] {
  const { index } = loadFacts(userId);
  const out = checkResumeContent(v.content, index).filter(isBlockingWarning);
  const cr = v.claimReview as ClaimReviewResult | null;
  if (cr?.ai) {
    for (const c of cr.ai.claims) if (c.verdict === "unsupported") out.push({ code: "ai_unsupported_claim", message: `Claim review: unsupported — ${c.reason || c.text}`.slice(0, 300), ...(c.entryId ? { entryId: c.entryId } : {}) });
    for (const b of cr.ai.blockingErrors) out.push({ code: "ai_blocking_error", message: `Claim review: ${b}`.slice(0, 300) });
  }
  return out;
}

/** Full validation across PDF, DOCX and TXT generated from the same canonical content. Does not persist. */
export async function computeValidation(userId: string, v: ResumeVersion): Promise<ResumeValidation> {
  const rule = ruleForVersion(userId, v);
  const formats: FormatValidation[] = [];
  for (const f of ["pdf", "docx", "txt"] as const) formats.push((await renderAndCheck(v.content, rule.rules, f)).validation);
  const claims = blockingClaims(userId, v);
  const crit = formats.flatMap((fv) => criticalFailures(fv).map((c) => ({ format: fv.format, key: c.key, detail: c.detail })));
  return { checkedAt: nowIso(), localeCode: rule.code, localeRuleVersion: rule.version, formats, blockingClaims: claims, criticalFailures: crit, passed: !crit.length && !claims.length };
}

function applyValidationStatus(v: ResumeVersion, validation: ResumeValidation) {
  if (v.status === "submitted") return; // immutable snapshot: never rewritten
  const next = validation.passed ? (v.status === "draft" ? "validated" : v.status) : v.status === "validated" ? "draft" : v.status;
  getDb().update(schema.resumeVersions).set({ validation, status: next, updatedAt: nowIso() }).where(eq(schema.resumeVersions.id, v.id)).run();
}

/** FR-11 validation; draft → validated when critical checks and claims pass. */
export async function validateResume(userId: string, resumeVersionId: string) {
  const v = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  const validation = await computeValidation(userId, v);
  applyValidationStatus(v, validation);
  audit(userId, "resume.validated", "resume_version", v.id, { passed: validation.passed, critical: validation.criticalFailures.length, blockingClaims: validation.blockingClaims.length });
  return { version: getOwned(schema.resumeVersions, v.id, userId, "Resume version"), validation };
}

function filenameFor(userId: string, v: ResumeVersion, format: ExportFormat, draft: boolean) {
  const job = v.jobId ? getOwned(schema.jobs, v.jobId, userId, "Job") : null;
  const tpl = getUserSettings(userId).exportFilenameTemplate;
  return buildExportFilename(tpl, { name: v.content.contact.name, company: job?.companyName ?? null, role: job?.title ?? (v.jobId ? null : "Resume"), locale: v.localeCode, version: v.version }, format, { draft });
}

/**
 * Export a file from the canonical content. "validated" mode is blocked (409 validation_failed) on any critical
 * check failure or blocking unsupported claim; "draft" mode is always allowed and labelled as a draft.
 */
export async function exportResume(userId: string, resumeVersionId: string, format: ExportFormat, opts: { mode?: "draft" | "validated" } = {}) {
  if (!["pdf", "docx", "txt"].includes(format)) throw badRequest("Format must be pdf, docx or txt");
  const mode = opts.mode ?? "draft";
  const v = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  const rule = ruleForVersion(userId, v);
  let full: ResumeValidation | null = null;
  if (mode === "validated") {
    full = await computeValidation(userId, v);
    applyValidationStatus(v, full);
    if (!full.passed) {
      audit(userId, "resume.export_blocked", "resume_version", v.id, { format, critical: full.criticalFailures.length, blockingClaims: full.blockingClaims.length });
      throw new AppError("validation_failed", "Validated export is blocked: fix the critical check failures and unsupported claims, or download a draft export.", 409, { criticalFailures: full.criticalFailures, blockingClaims: full.blockingClaims });
    }
  }
  const draft = mode === "draft";
  const { buffer, validation } = await renderAndCheck(v.content, rule.rules, format, { draft, title: `${v.content.contact.name} — ${v.name}` });
  const saved = saveUserFile(userId, buffer, `.${format}`);
  const id = newId();
  const filename = filenameFor(userId, v, format, draft);
  getDb()
    .insert(schema.resumeExports)
    .values({
      id,
      userId,
      resumeVersionId: v.id,
      format,
      filename,
      filePath: saved.relPath,
      fileHash: saved.sha256,
      size: saved.size,
      validated: !draft,
      validation: { mode, checkedAt: nowIso(), format: validation, passed: full?.passed ?? criticalFailures(validation).length === 0, blockingClaims: full?.blockingClaims ?? blockingClaims(userId, v), localeCode: rule.code },
      localeRuleVersion: rule.version,
      createdAt: nowIso(),
    })
    .run();
  audit(userId, "resume.exported", "resume_export", id, { format, mode, resumeVersionId: v.id });
  const row = getOwned(schema.resumeExports, id, userId, "Export");
  return { export: row, downloadUrl: `/api/exports/${id}/download`, validation };
}

/** Render without saving (preview / "Render PDF"). Always labelled as a draft. */
export async function previewRender(userId: string, resumeVersionId: string, format: ExportFormat) {
  const v = getOwned(schema.resumeVersions, resumeVersionId, userId, "Resume version");
  const rule = ruleForVersion(userId, v);
  const { buffer, validation } = await renderAndCheck(v.content, rule.rules, format, { draft: true });
  return { buffer, validation, filename: filenameFor(userId, v, format, true) };
}

export function listExports(userId: string, resumeVersionId?: string) {
  const db = getDb();
  const cond = resumeVersionId ? and(eq(schema.resumeExports.userId, userId), eq(schema.resumeExports.resumeVersionId, resumeVersionId)) : eq(schema.resumeExports.userId, userId);
  return db.select().from(schema.resumeExports).where(cond).orderBy(desc(schema.resumeExports.createdAt)).all();
}

/** Ownership-checked download of an exported file (404 for other users). */
export function downloadExport(userId: string, exportId: string): Response {
  const e = getOwned(schema.resumeExports, exportId, userId, "Export");
  const buf = readUserFile(e.filePath);
  return fileResponse(buf, e.filename, MIME_BY_EXT[`.${e.format}`] ?? "application/octet-stream");
}
