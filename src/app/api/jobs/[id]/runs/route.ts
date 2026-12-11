import { route } from "@/lib/api";
import { latestRunForJob } from "@/lib/services/orchestrator";

/** Latest "Prepare application" run for a job (null if none). */
export const GET = route<{ id: string }>(async ({ user, params }) => ({ run: latestRunForJob(user.id, params.id) }));
