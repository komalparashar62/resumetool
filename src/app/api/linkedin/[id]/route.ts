import { route, body, z } from "@/lib/api";
import { deleteLinkedIn, getLinkedInDetail, reviseLinkedIn } from "@/lib/services/linkedin";

export const GET = route<{ id: string }>(async ({ user, params }) => getLinkedInDetail(user.id, params.id));

const Rev = z.object({ sections: z.array(z.object({ key: z.string().max(100), content: z.string().max(10000) })).max(50) });
export const PATCH = route<{ id: string }>(async ({ user, params, req }) => {
  const input = await body(req, Rev);
  return reviseLinkedIn(user.id, params.id, input);
});

export const DELETE = route<{ id: string }>(async ({ user, params }) => deleteLinkedIn(user.id, params.id));
