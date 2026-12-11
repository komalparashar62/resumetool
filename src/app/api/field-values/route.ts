import { route } from "@/lib/api";
import { fieldValues } from "@/lib/services/screening";

/** Copyable application-form values (profile + preferences). Unknown values are null. */
export const GET = route(async ({ user }) => ({ fields: fieldValues(user.id) }));
