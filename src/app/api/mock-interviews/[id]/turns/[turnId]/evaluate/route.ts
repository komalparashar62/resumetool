import { route } from "@/lib/api";
import { evaluateTurn } from "@/lib/services/mock";

/** Retry evaluation of a saved answer. */
export const POST = route<{ id: string; turnId: string }>(async ({ user, params }) => evaluateTurn(user.id, params.id, params.turnId));
