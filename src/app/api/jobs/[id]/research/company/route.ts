import { route, body, z } from "@/lib/api";
import { confirmCompany, ensureJobCompany } from "@/lib/services/research";

const Confirm = z.object({
  name: z.string().trim().min(1).max(300),
  domain: z.string().trim().max(300).nullable().optional(),
  confirmed: z.boolean().optional(),
});

/** Confirm the employer identity for this job (name + official domain). */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Confirm);
  const company = ensureJobCompany(user.id, params.id, input.name);
  return { company: confirmCompany(user.id, company.id, { name: input.name, domain: input.domain ?? null, confirmed: input.confirmed ?? true }) };
});
