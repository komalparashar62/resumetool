import { route } from "@/lib/api";
import { acceptedNotes } from "@/lib/services/chat";

/** Preference notes the user accepted in chat (not applied to preferences automatically). */
export const GET = route(async ({ user }) => ({ notes: acceptedNotes(user.id) }));
