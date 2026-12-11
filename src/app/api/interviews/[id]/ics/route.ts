import { route } from "@/lib/api";
import { interviewIcs } from "@/lib/services/tracker";
import { safeFilename } from "@/lib/files";

/** Download a standards-compliant .ics for an interview round. Works without any calendar credentials. */
export const GET = route<{ id: string }>(async ({ user, params }) => {
  const { filename, content } = interviewIcs(user.id, params.id);
  return new Response(content, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFilename(filename)}"`,
      "Cache-Control": "private, no-store",
    },
  });
});
