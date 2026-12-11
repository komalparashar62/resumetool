import { route, query } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { listDocuments, uploadDocument, DOCUMENT_CATEGORIES } from "@/lib/services/documents";

/** List vault documents. Query: category, jobId. */
export const GET = route(async ({ user, req }) => {
  const q = query(req);
  return { documents: listDocuments(user.id, { category: q.get("category"), jobId: q.get("jobId") }), categories: DOCUMENT_CATEGORIES };
});

/** Upload (multipart: file, category, jobId?, evidenceId?, notes?). Validates size, type and magic bytes. */
export const POST = route(async ({ user, req }) => {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw badRequest("Expected a multipart form upload");
  }
  const file = form.get("file");
  if (!file || typeof file === "string") throw badRequest("Choose a file to upload");
  const f = file as File;
  const str = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const document = uploadDocument(user.id, { filename: f.name, mime: f.type, bytes: Buffer.from(await f.arrayBuffer()), category: str("category") ?? "other", jobId: str("jobId"), evidenceId: str("evidenceId"), notes: str("notes") });
  return { document };
});
