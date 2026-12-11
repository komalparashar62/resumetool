import { route, body, z } from "@/lib/api";
import { deletePortfolioFamily, getArtifactDetail, reviseArtifact } from "@/lib/services/portfolio";

export const GET = route<{ id: string }>(async ({ user, params }) => getArtifactDetail(user.id, params.id));

const Rev = z.object({ title: z.string().max(300).nullable().optional(), sections: z.array(z.object({ key: z.string().max(50), content: z.string().max(20000) })).max(20) });

/** Save edits as a new version (redaction must be approved again). */
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Rev);
  return reviseArtifact(user.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deletePortfolioFamily(user.id, params.id));
