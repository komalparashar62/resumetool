import { route } from "@/lib/api";
import { cancelRun } from "@/lib/services/orchestrator";

export const POST = route<{ id: string }>(async ({ user, params }) => ({ run: cancelRun(user.id, params.id) }));
