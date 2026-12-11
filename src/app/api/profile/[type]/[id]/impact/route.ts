import { route } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { deleteImpact } from "@/lib/services/profile";
import { BASIC_TYPES, type BasicType } from "@/lib/services/profile/schemas";

/** What deleting this record would affect (dependent evidence, resumes, stories). */
export const GET = route<{ type: string; id: string }>(async ({ user, params }) => {
  if (!(BASIC_TYPES as readonly string[]).includes(params.type)) throw notFound("Record type");
  return { impact: deleteImpact(user.id, params.type as BasicType, params.id) };
});
