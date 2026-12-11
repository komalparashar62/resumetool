import { route, query } from "@/lib/api";
import { exportTeardown } from "@/lib/services/teardown";
import { fileResponse } from "@/lib/files";

/** Download as Markdown (?format=md) or plain text (?format=txt). */
export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  const format = query(req).get("format") === "txt" ? "txt" : "md";
  const out = exportTeardown(user.id, params.id, format);
  return fileResponse(Buffer.from(out.content, "utf8"), out.filename, out.mime);
});
