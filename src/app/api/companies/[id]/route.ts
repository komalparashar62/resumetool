import { route, body, query, z } from "@/lib/api";
import { confirmCompany, researchView } from "@/lib/services/research";

export const GET = route<{ id: string }>(async ({ user, params, req }) => researchView(user.id, { companyId: params.id, versionId: query(req).get("versionId") }));

const Patch = z.object({
  name: z.string().trim().min(1).max(300).optional(),
  domain: z.string().trim().max(300).nullable().optional(),
  confirmed: z.boolean().optional(),
  notes: z.string().max(20000).nullable().optional(),
});

export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Patch);
  return { company: confirmCompany(user.id, params.id, input) };
});
