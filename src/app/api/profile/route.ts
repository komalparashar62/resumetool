import { route, body } from "@/lib/api";
import { profileOverview, updatePersonal, getPersonal } from "@/lib/services/profile";
import { PersonalInput } from "@/lib/services/profile/schemas";

/** Profile overview: personal details, completeness, pending approvals, experience totals, counts. */
export const GET = route(async ({ user }) => profileOverview(user.id));

const Patch = PersonalInput.partial();
/** Update personal details and contact links. */
export const PATCH = route(async ({ user, req }) => {
  const input = await body(req, Patch);
  updatePersonal(user.id, input);
  return { personal: getPersonal(user.id) };
});
