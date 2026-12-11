import { route, query } from "@/lib/api";
import { fileResponse } from "@/lib/files";
import { exportArtifact, EXPORT_FORMATS, type ExportFormat } from "@/lib/services/portfolio";

export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  const f = query(req).get("format") ?? "md";
  const format: ExportFormat = (EXPORT_FORMATS as readonly string[]).includes(f) ? (f as ExportFormat) : "md";
  const { buf, filename, mime } = await exportArtifact(user.id, params.id, format);
  return fileResponse(buf, filename, mime);
});
