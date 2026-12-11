import { route, body, z, query } from "@/lib/api";
import { deleteDocument, deletionImpact, downloadDocument, updateDocument, DOCUMENT_CATEGORIES } from "@/lib/services/documents";

/** Download (ownership-checked). `?impact=1` returns what deletion would affect instead. */
export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  if (query(req).get("impact") === "1") return { impact: deletionImpact(user.id, params.id) };
  return downloadDocument(user.id, params.id);
});

const Patch = z.object({
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  jobId: z.string().min(1).nullable().optional(),
  evidenceId: z.string().min(1).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  filename: z.string().trim().min(1).max(120).optional(),
});

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  return { document: updateDocument(user.id, params.id, input) };
});

/** Delete the stored file and its record (the UI confirms first). */
export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteDocument(user.id, params.id));
