import { route, body, z } from "@/lib/api";
import { ContentSchema, deleteResumeVersion, deletionImpact, getResumeDetail, saveResumeRevision } from "@/lib/services/resume";
import type { ResumeContent } from "@/lib/db/schema";

export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  if (req.nextUrl.searchParams.get("impact") === "1") {
    const { exportRows, version, ...impact } = deletionImpact(user.id, params.id);
    return { impact, exports: exportRows.length, versionId: version.id };
  }
  return getResumeDetail(user.id, params.id);
});

const Put = z.object({ content: ContentSchema });
/** Manual edit → new revision (submitted versions are immutable). */
export const PUT = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Put);
  return { version: saveResumeRevision(user.id, params.id, input.content as ResumeContent) };
});

const Del = z.object({ confirm: z.boolean() });
/** Delete a version and its exported files; requires { confirm: true } (409 with impact otherwise). */
export const DELETE = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Del);
  return deleteResumeVersion(user.id, params.id, input.confirm);
});
