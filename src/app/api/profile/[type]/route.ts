import { route, body } from "@/lib/api";
import { notFound } from "@/lib/errors";
import { createRecord, listRecords } from "@/lib/services/profile";
import { BASIC_TYPES, INPUT_BY_TYPE, type BasicType } from "@/lib/services/profile/schemas";

function basicType(t: string): BasicType {
  if (!(BASIC_TYPES as readonly string[]).includes(t)) throw notFound("Record type");
  return t as BasicType;
}

/** List records of a type (experiences | education | certifications | skills | projects). ?archived=1 includes archived. */
export const GET = route<{ type: string }>(async ({ user, params, req }) => {
  const type = basicType(params.type);
  const includeArchived = req.nextUrl.searchParams.get("archived") === "1";
  return { items: listRecords(user.id, type, { includeArchived }) };
});

/** Create a record manually. Records start as drafts and need explicit approval. */
export const POST = route<{ type: string }>(async ({ user, params, req }) => {
  const type = basicType(params.type);
  const input = await body(req, INPUT_BY_TYPE[type] as any);
  const item = createRecord(user.id, type, input as Record<string, unknown>, { source: "manual" });
  return { item };
});
