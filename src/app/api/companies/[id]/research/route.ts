import { route, body, z } from "@/lib/api";
import { researchView, runCompanyResearch } from "@/lib/services/research";
import { PastedSourcesSchema } from "@/lib/research/schemas";

const Run = z.object({ refresh: z.boolean().optional(), manualNotes: z.string().max(20000).nullable().optional(), pastedSources: PastedSourcesSchema });

export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Run);
  const version = await runCompanyResearch(user.id, { companyId: params.id, refresh: input.refresh ?? true, manualNotes: input.manualNotes ?? null, pastedSources: input.pastedSources?.map((p) => ({ url: p.url ?? null, title: p.title ?? null, text: p.text })) });
  return { version: { id: version.id, status: version.status, error: version.error }, ...researchView(user.id, { companyId: params.id, versionId: version.id }) };
});
