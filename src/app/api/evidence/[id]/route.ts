import { route, body } from "@/lib/api";
import { desc, and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { deleteRecord, getRecord, updateRecord, evidenceApprovalErrors } from "@/lib/services/profile";
import { attachmentInfo } from "@/lib/services/profile/attachments";
import { EvidenceInput } from "@/lib/services/profile/schemas";

/** Evidence with its revision history, attachment info and current approval blockers. */
export const GET = route<{ id: string }>(async ({ user, params }) => {
  const item = getRecord(user.id, "evidence", params.id);
  const revisions = getDb()
    .select({ id: schema.evidenceRevisions.id, revision: schema.evidenceRevisions.revision, createdAt: schema.evidenceRevisions.createdAt, snapshot: schema.evidenceRevisions.snapshot })
    .from(schema.evidenceRevisions)
    .where(and(eq(schema.evidenceRevisions.userId, user.id), eq(schema.evidenceRevisions.evidenceId, params.id)))
    .orderBy(desc(schema.evidenceRevisions.revision))
    .all();
  return { item, revisions, attachment: attachmentInfo(user.id, item.attachmentDocumentId), approvalBlockers: evidenceApprovalErrors(user.id, item as any) };
});

/** Edit evidence: bumps the revision, snapshots it and marks dependent drafts stale. */
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, EvidenceInput.partial());
  const { record, warnings } = updateRecord(user.id, "evidence", params.id, input as Record<string, unknown>);
  return { item: record, warnings };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => ({ deleted: true, impact: deleteRecord(user.id, "evidence", params.id) }));
