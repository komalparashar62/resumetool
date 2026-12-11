import { route, body, z } from "@/lib/api";
import { assembleResume, generateResume, jobResumeOverview } from "@/lib/services/resume";

/** Resume versions for a job + AI status + locale options. */
export const GET = route<{ id: string }>(async ({ user, params }) => jobResumeOverview(user.id, params.id));

const Create = z.object({ mode: z.enum(["generate", "assemble"]), localeCode: z.string().min(2).max(20).nullable().optional(), name: z.string().max(200).nullable().optional() });

/** Generate (AI) or assemble (deterministic, no AI) a new draft for this job. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Create);
  const opts = { localeCode: input.localeCode ?? undefined, name: input.name ?? undefined };
  const version = input.mode === "generate" ? await generateResume(user.id, params.id, opts) : await assembleResume(user.id, params.id, opts);
  return { version };
});
