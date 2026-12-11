import { route, body, z } from "@/lib/api";
import { getJobWorkspace, rescoreJob } from "@/lib/services/jobs";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  const ws = getJobWorkspace(user.id, params.id);
  return { analysis: ws.analysis, history: ws.analysisHistory };
});

const Post = z.object({ action: z.literal("rescore") });

/** Deterministic recalculation (no AI) from current requirements and match states/overrides. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  await body(req, Post);
  return { analysis: rescoreJob(user.id, params.id) };
});
