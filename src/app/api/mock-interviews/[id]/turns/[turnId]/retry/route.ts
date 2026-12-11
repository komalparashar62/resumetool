import { route } from "@/lib/api";
import { retryQuestion } from "@/lib/services/mock";

/** New attempt at the same question; earlier attempts are kept. */
export const POST = route<{ id: string; turnId: string }>(async ({ user, params }) => retryQuestion(user.id, params.id, params.turnId));
