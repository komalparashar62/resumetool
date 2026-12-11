import { route, body } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";
import { deleteRecord, getRecord, updateRecord } from "@/lib/services/profile";
import { StoryInput } from "@/lib/services/profile/schemas";

export const GET = route<{ id: string }>(async ({ user, params }) => ({ item: getRecord(user.id, "stories", params.id) }));

/** Edit a story. Saving after review clears the stale flag. */
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = (await body(req, StoryInput.partial())) as Record<string, unknown>;
  const { record, warnings } = updateRecord(user.id, "stories", params.id, input);
  getDb().update(schema.stories).set({ stale: false }).where(and(eq(schema.stories.id, params.id), eq(schema.stories.userId, user.id))).run();
  return { item: { ...record, stale: false }, warnings };
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => ({ deleted: true, impact: deleteRecord(user.id, "stories", params.id) }));
