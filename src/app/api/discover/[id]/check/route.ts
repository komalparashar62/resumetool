import { route } from "@/lib/api";
import { checkPosting } from "@/lib/services/discover";

/** Check the original link: active / expired / inaccessible / unknown. */
export const POST = route<{ id: string }>(async ({ user, params }) => checkPosting(user.id, params.id));
