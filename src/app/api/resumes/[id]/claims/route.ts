import { route } from "@/lib/api";
import { reviewClaims } from "@/lib/services/resume";

/** Deterministic claim checks + AI claim review (deterministic only when no provider). */
export const POST = route<{ id: string }>(async ({ user, params }) => reviewClaims(user.id, params.id));
