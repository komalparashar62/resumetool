import { route, body, z } from "@/lib/api";
import { exportResume } from "@/lib/services/resume";

const Input = z.object({ format: z.enum(["pdf", "docx", "txt"]), mode: z.enum(["draft", "validated"]).default("draft") });
/** Save an export. Validated mode returns 409 validation_failed on critical failures/unsupported claims. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  return exportResume(user.id, params.id, input.format, { mode: input.mode });
});
