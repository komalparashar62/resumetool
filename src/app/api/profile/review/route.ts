import { route, body, z } from "@/lib/api";
import { reviewQueue, setStatus, pendingApprovals } from "@/lib/services/profile";
import { importsForReview, markImportReviewed } from "@/lib/services/profile/import";
import { RECORD_TYPES } from "@/lib/services/profile/schemas";

/** Draft items awaiting review (imported, AI-suggested, mined or manual), plus recent extracted imports. */
export const GET = route(async ({ user }) => {
  const imports = importsForReview(user.id).map((i) => ({
    id: i.id,
    filename: i.filename,
    createdAt: i.createdAt,
    warnings: i.warnings,
    personal: (i.extraction as any)?.personal ?? null,
    missingFields: (i.extraction as any)?.missing_fields ?? [],
    isFixture: !!(i.extraction as any)?.isFixture,
    model: (i.extraction as any)?.model ?? null,
  }));
  return { items: reviewQueue(user.id), pending: pendingApprovals(user.id), imports };
});

const Action = z.object({
  action: z.enum(["approve", "reject", "archive", "restore"]),
  items: z.array(z.object({ type: z.enum(RECORD_TYPES as [string, ...string[]]), id: z.string().min(1).max(64) })).min(1).max(500),
  importId: z.string().max(64).optional(),
});

/** Approve / reject / archive / restore one or many items. Approval is always an explicit user action. */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, Action);
  const result = setStatus(user.id, input.items as any, input.action);
  if (input.importId) markImportReviewed(user.id, input.importId);
  return { ...result, pending: pendingApprovals(user.id) };
});
