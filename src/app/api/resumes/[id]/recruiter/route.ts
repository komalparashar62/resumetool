import { route } from "@/lib/api";
import { runRecruiterReview } from "@/lib/services/resume";

/** Simulated HR / hiring-manager / seniority review + deterministic ATS perspective. Changes nothing. */
export const POST = route<{ id: string }>(async ({ user, params }) => ({ review: await runRecruiterReview(user.id, params.id) }));
