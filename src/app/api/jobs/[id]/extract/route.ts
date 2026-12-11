import { route } from "@/lib/api";
import { extractJob } from "@/lib/services/jobs";

/** Step A: (re-)extract metadata and requirements for the current JD version. User corrections are preserved. */
export const POST = route<{ id: string }>(async ({ user, params }) => extractJob(user.id, params.id));
