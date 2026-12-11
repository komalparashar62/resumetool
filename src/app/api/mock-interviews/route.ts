import { route, body, z } from "@/lib/api";
import { listSessions, startSession } from "@/lib/services/mock";
import { DIFFICULTIES } from "@/lib/mock/rubric";

export const GET = route(async ({ user }) => ({ sessions: listSessions(user.id) }));

const Start = z.object({
  role: z.string().min(1).max(200),
  round: z.string().min(1).max(100),
  difficulty: z.enum(DIFFICULTIES),
  totalQuestions: z.number().int().min(1).max(15),
  jobId: z.string().nullable().optional(),
  companyFocus: z.boolean().optional(),
});

export const POST = route(async ({ user, req }) => {
  const input = await body(req, Start);
  return startSession(user.id, input);
});
