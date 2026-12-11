import { route, body, z } from "@/lib/api";
import { revertLocaleRule } from "@/lib/services/resume";

const Input = z.object({ code: z.string().min(2).max(20) });
/** Stop using your versions for a country; the system default applies again (history kept). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Input);
  return { rule: revertLocaleRule(user.id, input.code) };
});
