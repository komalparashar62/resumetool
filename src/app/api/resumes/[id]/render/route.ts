import { route } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { fileResponse, MIME_BY_EXT } from "@/lib/files";
import { previewRender, type ExportFormat } from "@/lib/services/resume";

/** Render a draft file for preview without saving an export. */
export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  const format = (req.nextUrl.searchParams.get("format") ?? "pdf") as ExportFormat;
  if (!["pdf", "docx", "txt"].includes(format)) throw badRequest("Format must be pdf, docx or txt");
  const r = await previewRender(user.id, params.id, format);
  return fileResponse(r.buffer, r.filename, MIME_BY_EXT[`.${format}`]);
});
