import { route, body } from "@/lib/api";
import { getOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { addTimelineEvent, listTimeline } from "@/lib/services/tracker";
import { TimelineEventBody } from "@/lib/services/tracker/schemas";

export const GET = route<{ id: string }>(async ({ user, params }) => {
  getOwned(schema.jobs, params.id, user.id, "Job");
  return { events: listTimeline(user.id, params.id) };
});

/** Add a note or a "response received" event. */
export const POST = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, TimelineEventBody);
  return { event: addTimelineEvent(user.id, params.id, input) };
});
