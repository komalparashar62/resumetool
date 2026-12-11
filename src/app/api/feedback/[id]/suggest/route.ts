import { route } from "@/lib/api";
import { suggestFromFeedback } from "@/lib/services/feedback";

/** AI suggestions (feedback_suggest). Nothing is created automatically. */
export const POST = route<{ id: string }>(async ({ user, params }) => suggestFromFeedback(user.id, params.id));
