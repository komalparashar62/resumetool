import { route, body } from "@/lib/api";
import { createRecord, listRecords } from "@/lib/services/profile";
import { StoryInput } from "@/lib/services/profile/schemas";

export const GET = route(async ({ user, req }) => ({ items: listRecords(user.id, "stories", { includeArchived: req.nextUrl.searchParams.get("archived") === "1" }) }));

export const POST = route(async ({ user, req }) => {
  const input = await body(req, StoryInput);
  return { item: createRecord(user.id, "stories", input as Record<string, unknown>, { source: "manual" }) };
});
