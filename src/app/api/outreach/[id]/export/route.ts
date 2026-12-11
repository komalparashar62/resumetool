import { route, query } from "@/lib/api";
import { fileResponse, MIME_BY_EXT } from "@/lib/files";
import { exportDraft } from "@/lib/services/outreach";

export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  const format = query(req).get("format") === "md" ? "md" : "txt";
  const { body, filename } = exportDraft(user.id, params.id, format);
  return fileResponse(Buffer.from(body, "utf8"), filename, MIME_BY_EXT[`.${format}`]);
});
