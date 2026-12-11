import { route } from "@/lib/api";
import { verifyResource } from "@/lib/services/learning";

/** Re-check that a resource link is reachable. */
export const POST = route<{ id: string }>(async ({ user, params }) => verifyResource(user.id, params.id));
