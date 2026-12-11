import { route } from "@/lib/api";
import { getDueItems } from "@/lib/services/tracker";

/** In-app due indicators: upcoming interviews, overdue and due follow-ups. */
export const GET = route(async ({ user }) => getDueItems(user.id));
