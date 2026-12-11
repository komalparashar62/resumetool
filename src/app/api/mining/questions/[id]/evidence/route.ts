import { route, body } from "@/lib/api";
import { createEvidenceFromQuestion } from "@/lib/services/profile/mining";
import { EvidenceInput } from "@/lib/services/profile/schemas";

/** Create a DRAFT evidence item (source "mining") from an answered question. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, EvidenceInput);
  return createEvidenceFromQuestion(user.id, params.id, input as Record<string, unknown>);
});
