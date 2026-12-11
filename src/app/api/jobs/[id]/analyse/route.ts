import { route } from "@/lib/api";
import { analyseJob } from "@/lib/services/jobs";

/** Step B ("Save & analyse" / "Rerun matching"): AI matching + deterministic scoring. Creates a new analysis version. */
export const POST = route<{ id: string }>(async ({ user, params }) => ({ analysis: await analyseJob(user.id, params.id) }));
