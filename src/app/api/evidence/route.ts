import { route, body } from "@/lib/api";
import { createRecord, listRecords } from "@/lib/services/profile";
import { EvidenceInput } from "@/lib/services/profile/schemas";

/** List evidence. Filters: ?parentType=&parentId=&status=&archived=1 */
export const GET = route(async ({ user, req }) => {
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status") as any;
  let items = listRecords(user.id, "evidence", { includeArchived: sp.get("archived") === "1", status: status || undefined });
  const pt = sp.get("parentType");
  const pid = sp.get("parentId");
  if (pt) items = items.filter((e) => e.parentType === pt);
  if (pid) items = items.filter((e) => e.parentId === pid);
  return { items };
});

/** Create evidence (always a draft; approval is a separate explicit action). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, EvidenceInput);
  return { item: createRecord(user.id, "evidence", input as Record<string, unknown>, { source: "manual" }) };
});
