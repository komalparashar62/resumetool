import { route, body, z } from "@/lib/api";
import { getAIStatus } from "@/lib/ai/provider";
import { deleteJob, getJobWorkspace, listApprovedFacts, updateJob } from "@/lib/services/jobs";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  const ws = getJobWorkspace(user.id, params.id);
  const ai = getAIStatus(user.id);
  return { ...ws, approvedFacts: listApprovedFacts(user.id), ai: { configured: ai.configured, isFixture: ai.isFixture, model: ai.model } };
});

const Patch = z.object({
  title: z.string().min(1).max(300).optional(),
  companyName: z.string().max(200).nullable().optional(),
  workModel: z.enum(["remote", "hybrid", "onsite", ""]).nullable().optional(),
  seniority: z.string().max(100).nullable().optional(),
  language: z.string().max(40).nullable().optional(),
  compensation: z.string().max(300).nullable().optional(),
  deadline: z.string().max(100).nullable().optional(),
  visaSponsorship: z.string().max(300).nullable().optional(),
  archived: z.boolean().optional(),
});

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  return { job: updateJob(user.id, params.id, input) };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteJob(user.id, params.id));
