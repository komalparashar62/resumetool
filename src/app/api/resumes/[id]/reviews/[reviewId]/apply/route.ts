import { route, body, z } from "@/lib/api";
import { getOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { notFound } from "@/lib/errors";
import { applySuggestions } from "@/lib/services/resume";

const Input = z.object({ suggestionIds: z.array(z.string().min(1).max(64)).min(1).max(30) });
/** Apply explicitly approved suggestions → new draft version (each re-checked for unsupported claims). */
export const POST = route<{ id: string; reviewId: string }>(async ({ user, params, req }) => {
  const input = await body(req, Input);
  const review = getOwned(schema.resumeReviews, params.reviewId, user.id, "Review");
  if (review.resumeVersionId !== params.id) throw notFound("Review");
  return applySuggestions(user.id, review.id, input.suggestionIds);
});
