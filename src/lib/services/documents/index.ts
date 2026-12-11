import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { badRequest } from "../../errors";
import { newId, nowIso } from "../../util";
import { audit } from "../../audit";
import { deleteUserFile, fileResponse, MIME_BY_EXT, readUserFile, safeFilename, saveUserFile, validateUpload } from "../../files";
import { getOwned } from "../ownership";

export const DOCUMENT_CATEGORIES = ["resume", "cover_letter", "certificate", "offer", "evidence", "portfolio", "other"] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

function documentRows(userId: string, opts: { category?: string | null; jobId?: string | null } = {}) {
  const conds = [eq(schema.documents.userId, userId)];
  if (opts.category) conds.push(eq(schema.documents.category, opts.category));
  if (opts.jobId) conds.push(eq(schema.documents.jobId, opts.jobId));
  return getDb()
    .select({ d: schema.documents, jobTitle: schema.jobs.title, companyName: schema.jobs.companyName, evidenceClaim: schema.evidence.claim })
    .from(schema.documents)
    .leftJoin(schema.jobs, eq(schema.documents.jobId, schema.jobs.id))
    .leftJoin(schema.evidence, eq(schema.documents.evidenceId, schema.evidence.id))
    .where(and(...conds))
    .orderBy(desc(schema.documents.createdAt))
    .all()
    .map((r) => {
      const { filePath: _omit, ...doc } = r.d;
      return { ...doc, jobTitle: r.jobTitle ?? null, companyName: r.companyName ?? null, evidenceClaim: r.evidenceClaim ?? null };
    });
}

export function listDocuments(userId: string, opts: { category?: string | null; jobId?: string | null } = {}) {
  return documentRows(userId, opts);
}

function linkedEvidenceCount(userId: string, documentId: string) {
  return getDb()
    .select({ id: schema.evidence.id })
    .from(schema.evidence)
    .where(and(eq(schema.evidence.userId, userId), eq(schema.evidence.attachmentDocumentId, documentId)))
    .all().length;
}

/** Validate (size, extension, declared type, magic bytes) and store a private file. */
export function uploadDocument(userId: string, input: { filename: string; mime: string; bytes: Buffer; category: string; jobId?: string | null; evidenceId?: string | null; notes?: string | null }) {
  if (!DOCUMENT_CATEGORIES.includes(input.category as DocumentCategory)) throw badRequest(`Unknown category ${input.category}`);
  if (input.jobId) getOwned(schema.jobs, input.jobId, userId, "Job");
  if (input.evidenceId) getOwned(schema.evidence, input.evidenceId, userId, "Evidence");
  const ext = validateUpload(input.filename, input.mime, input.bytes);
  const saved = saveUserFile(userId, input.bytes, ext);
  const id = newId();
  getDb()
    .insert(schema.documents)
    .values({ id, userId, filename: safeFilename(input.filename), mime: MIME_BY_EXT[ext] ?? "application/octet-stream", size: saved.size, category: input.category, filePath: saved.relPath, sha256: saved.sha256, jobId: input.jobId ?? null, evidenceId: input.evidenceId ?? null, notes: input.notes?.trim() || null, createdAt: nowIso() })
    .run();
  audit(userId, "document.upload", "document", id, { category: input.category, size: saved.size });
  return documentRows(userId).find((d) => d.id === id)!;
}

export function updateDocument(userId: string, id: string, patch: { category?: string; jobId?: string | null; evidenceId?: string | null; notes?: string | null; filename?: string }) {
  getOwned(schema.documents, id, userId, "Document");
  const set: Partial<typeof schema.documents.$inferInsert> = {};
  if (patch.category !== undefined) {
    if (!DOCUMENT_CATEGORIES.includes(patch.category as DocumentCategory)) throw badRequest(`Unknown category ${patch.category}`);
    set.category = patch.category;
  }
  if (patch.jobId !== undefined) {
    if (patch.jobId) getOwned(schema.jobs, patch.jobId, userId, "Job");
    set.jobId = patch.jobId;
  }
  if (patch.evidenceId !== undefined) {
    if (patch.evidenceId) getOwned(schema.evidence, patch.evidenceId, userId, "Evidence");
    set.evidenceId = patch.evidenceId;
  }
  if (patch.notes !== undefined) set.notes = patch.notes?.trim() || null;
  if (patch.filename !== undefined) set.filename = safeFilename(patch.filename);
  if (Object.keys(set).length) getDb().update(schema.documents).set(set).where(eq(schema.documents.id, id)).run();
  return documentRows(userId).find((d) => d.id === id)!;
}

/** Ownership-checked download. */
export function downloadDocument(userId: string, id: string): Response {
  const doc = getOwned(schema.documents, id, userId, "Document");
  return fileResponse(readUserFile(doc.filePath), doc.filename, doc.mime);
}

export function deletionImpact(userId: string, id: string) {
  const doc = getOwned(schema.documents, id, userId, "Document");
  return { filename: doc.filename, linkedEvidence: linkedEvidenceCount(userId, id), linkedJob: !!doc.jobId };
}

/** Delete the file and its row. Evidence attachment pointers to this file are cleared (the evidence itself is untouched). */
export function deleteDocument(userId: string, id: string) {
  const doc = getOwned(schema.documents, id, userId, "Document");
  const db = getDb();
  deleteUserFile(doc.filePath);
  db.transaction(() => {
    db.update(schema.evidence).set({ attachmentDocumentId: null }).where(and(eq(schema.evidence.userId, userId), eq(schema.evidence.attachmentDocumentId, id))).run();
    db.delete(schema.documents).where(eq(schema.documents.id, id)).run();
  });
  audit(userId, "document.delete", "document", id, { category: doc.category });
  return { deleted: true };
}
