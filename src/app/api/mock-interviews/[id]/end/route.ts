import { route } from "@/lib/api";
import { endSession } from "@/lib/services/mock";

export const POST = route<{ id: string }>(async ({ user, params }) => endSession(user.id, params.id));
