import { route, body, z } from "@/lib/api";
import { changeLocale } from "@/lib/services/resume";

const Input = z.object({ localeCode: z.string().min(2).max(20) });
/** Change locale → new draft version. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  return { version: changeLocale(user.id, params.id, input.localeCode) };
});
