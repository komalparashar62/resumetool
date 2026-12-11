import { route, body, z } from "@/lib/api";
import { assembleResume, generateResume, listResumeLibrary } from "@/lib/services/resume";

/** Resume library: every version (job-tailored and base resumes) and exports. */
export const GET = route(async ({ user }) => listResumeLibrary(user.id));

const Create = z.object({ mode: z.enum(["generate", "assemble"]), localeCode: z.string().min(2).max(20).nullable().optional(), name: z.string().max(200).nullable().optional() });

/** Create a base resume (not tied to a job). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Create);
  const opts = { localeCode: input.localeCode ?? undefined, name: input.name ?? undefined };
  const version = input.mode === "generate" ? await generateResume(user.id, null, opts) : await assembleResume(user.id, null, opts);
  return { version };
});
