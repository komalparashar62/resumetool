import { route, body } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { deleteRecord, getRecord, updateRecord, childEvidenceIds } from "@/lib/services/profile";
import { BASIC_TYPES, INPUT_BY_TYPE, type BasicType } from "@/lib/services/profile/schemas";

function basicType(t: string): BasicType {
  if (!(BASIC_TYPES as readonly string[]).includes(t)) throw notFound("Record type");
  return t as BasicType;
}

export const GET = route<{ type: string; id: string }>(async ({ user, params }) => {
  const type = basicType(params.type);
  return { item: getRecord(user.id, type, params.id), evidenceIds: childEvidenceIds(user.id, type, params.id) };
});

export const PATCH = route<{ type: string; id: string }>(async ({ user, params, req }) => {
  const type = basicType(params.type);
  const input = await body(req, (INPUT_BY_TYPE[type] as any).partial());
  const { record, warnings } = updateRecord(user.id, type, params.id, input as Record<string, unknown>);
  return { item: record, warnings };
});

/** Delete after the user has seen the impact (GET …/impact). Dependent evidence is unlinked and flagged, never deleted. */
export const DELETE = route<{ type: string; id: string }>(async ({ user, params }) => {
  const type = basicType(params.type);
  const impact = deleteRecord(user.id, type, params.id);
  return { deleted: true, impact };
});
