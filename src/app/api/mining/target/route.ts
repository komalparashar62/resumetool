import { route, z } from "@/lib/api";
import { loadMiningTarget } from "@/lib/services/profile/mining";

const Q = z.object({ targetType: z.enum(["requirement", "project", "experience"]), targetId: z.string().min(1).max(64) });

/** Context for a mining target (requirement + job, project or role). 404 if not the user's. */
export const GET = route(async ({ user, req }) => {
  const sp = req.nextUrl.searchParams;
  const { targetType, targetId } = Q.parse({ targetType: sp.get("targetType"), targetId: sp.get("targetId") });
  const t = loadMiningTarget(user.id, targetType, targetId);
  return { target: { targetType: t.targetType, targetId: t.targetId, label: t.label, details: t.details, job: t.job, defaultParent: t.defaultParent } };
});
