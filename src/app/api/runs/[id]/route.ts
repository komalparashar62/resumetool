import { route } from "@/lib/api";
import { getRun } from "@/lib/services/orchestrator";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ run: getRun(user.id, params.id) }));
