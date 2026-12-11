import { route, body, z } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { importFromFile, importFromText, listImports } from "@/lib/services/profile/import";

export const GET = route(async ({ user }) => ({ imports: listImports(user.id) }));

const Paste = z.object({ text: z.string().min(1).max(200_000) });

/**
 * Import a resume: multipart `file` (PDF/DOCX/TXT) or JSON { text }. Creates DRAFT records only.
 * Unreadable/scanned files return { unreadable: true } with guidance to paste or enter manually.
 */
export const POST = route(async ({ user, req }) => {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") throw badRequest("Choose a PDF, DOCX or TXT file to upload");
    const bytes = Buffer.from(await (file as File).arrayBuffer());
    return importFromFile(user.id, { name: (file as File).name, type: (file as File).type, bytes });
  }
  const { text } = await body(req, Paste);
  return importFromText(user.id, text);
});
