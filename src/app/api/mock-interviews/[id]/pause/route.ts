import { route } from "@/lib/api";
import { pauseSession } from "@/lib/services/mock";

export const POST = route<{ id: string }>(async ({ user, params }) => pauseSession(user.id, params.id));
