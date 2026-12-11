import { route } from "@/lib/api";
import { deleteSavedFilter } from "@/lib/services/tracker";

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteSavedFilter(user.id, params.id));
