import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";
import { newId, nowIso } from "../../util";
import { notFound } from "../../errors";
import { audit } from "../../audit";
import { MIME_BY_EXT, readUserFile, saveUserFile, validateUpload } from "../../files";
import { findOwned } from "../ownership";
import { markProfileChanged } from "../stale";
import { recordEvidenceRevision } from "../context";
import { getRecord } from "./records";

export const ATTACHMENT_EXTS = [".pdf", ".docx", ".txt", ".md", ".png", ".jpg", ".jpeg"];

function bumpEvidence(userId: string, id: string, patch: Record<string, unknown>) {
  const before = getRecord(userId, "evidence", id);
  getDb()
    .update(schema.evidence)
    .set({ ...patch, revision: before.revision + 1, updatedAt: nowIso() })
    .where(and(eq(schema.evidence.id, id), eq(schema.evidence.userId, userId)))
    .run();
  const after = getRecord(userId, "evidence", id);
  recordEvidenceRevision(userId, after as any);
  if (before.status === "approved") markProfileChanged(userId, [id]);
  return after;
}

/** Upload a supporting document to the private vault (documents row, category "evidence") and link it. */
export function attachToEvidence(userId: string, evidenceId: string, file: { name: string; type: string; bytes: Buffer }) {
  getRecord(userId, "evidence", evidenceId);
  const ext = validateUpload(file.name, file.type, file.bytes, ATTACHMENT_EXTS);
  const saved = saveUserFile(userId, file.bytes, ext);
  const docId = newId();
  getDb()
    .insert(schema.documents)
    .values({ id: docId, userId, filename: file.name.slice(0, 200), mime: file.type || MIME_BY_EXT[ext] || "application/octet-stream", size: saved.size, category: "evidence", filePath: saved.relPath, sha256: saved.sha256, evidenceId, notes: "Evidence attachment", createdAt: nowIso() })
    .run();
  audit(userId, "evidence.attach", "evidence", evidenceId, { documentId: docId });
  return { evidence: bumpEvidence(userId, evidenceId, { attachmentDocumentId: docId }), documentId: docId };
}

/** Unlink the attachment (the document stays in the vault until deleted there). */
export function detachFromEvidence(userId: string, evidenceId: string) {
  const ev = getRecord(userId, "evidence", evidenceId);
  if (!ev.attachmentDocumentId) return { evidence: ev };
  getDb().update(schema.documents).set({ evidenceId: null }).where(and(eq(schema.documents.id, ev.attachmentDocumentId), eq(schema.documents.userId, userId))).run();
  audit(userId, "evidence.detach", "evidence", evidenceId);
  return { evidence: bumpEvidence(userId, evidenceId, { attachmentDocumentId: null }) };
}

export function readAttachment(userId: string, evidenceId: string) {
  const ev = getRecord(userId, "evidence", evidenceId);
  const doc = findOwned(schema.documents, ev.attachmentDocumentId, userId);
  if (!doc) throw notFound("Attachment");
  return { buf: readUserFile(doc.filePath), filename: doc.filename, mime: doc.mime };
}

export function attachmentInfo(userId: string, docId: string | null) {
  const doc = findOwned(schema.documents, docId, userId);
  return doc ? { id: doc.id, filename: doc.filename, mime: doc.mime, size: doc.size, createdAt: doc.createdAt } : null;
}
