import { route, query } from "@/lib/api";
import { computeSkillGaps } from "@/lib/services/learning";

/**
 * Skill-gap aggregation across selected saved jobs. Query: jobIds=a,b (default: non-archived analysed jobs),
 * categories=skill,tool (or "all"), mandatory=all|mandatory|preferred.
 */
export const GET = route(async ({ user, req }) => {
  const q = query(req);
  const jobIds = q.get("jobIds")?.split(",").map((s) => s.trim()).filter(Boolean) ?? null;
  const cat = q.get("categories");
  const categories = cat === null ? undefined : cat === "all" || cat === "" ? null : cat.split(",").map((s) => s.trim()).filter(Boolean);
  const m = q.get("mandatory");
  const mandatory = m === "mandatory" || m === "preferred" ? m : "all";
  return computeSkillGaps(user.id, { jobIds, categories, mandatory });
});
