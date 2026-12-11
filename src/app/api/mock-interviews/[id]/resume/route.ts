import { route } from "@/lib/api";
import { resumeSession } from "@/lib/services/mock";

export const POST = route<{ id: string }>(async ({ user, params }) => resumeSession(user.id, params.id));
