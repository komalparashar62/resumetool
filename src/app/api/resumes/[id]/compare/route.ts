import { route } from "@/lib/api";
import { badRequest } from "@/lib/errors";
import { compareResumeVersions } from "@/lib/services/resume";

/** Diff this version (before) against ?with=<other version id> (after). */
export const GET = route<{ id: string }>(async ({ user, params, req }) => {
  const other = req.nextUrl.searchParams.get("with");
  if (!other) throw badRequest("Pass ?with=<version id>");
  return { diff: compareResumeVersions(user.id, params.id, other) };
});
