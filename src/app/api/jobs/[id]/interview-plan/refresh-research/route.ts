import { route } from "@/lib/api";
import { planView, refreshInterviewPlanWithResearch } from "@/lib/services/interview";

/** Regenerate only the company-specific questions using the latest research. */
export const POST = route<{ id: string }>(async ({ user, params }) => {
  await refreshInterviewPlanWithResearch(user.id, params.id);
  return planView(user.id, params.id);
});
