import { route, body } from "@/lib/api";
import { listLocaleRules, saveLocaleRule, SaveLocaleRuleInput, verificationLabel } from "@/lib/services/resume";

/** Effective locale profile per country (user version or system default) with version history. */
export const GET = route(async ({ user }) => ({
  locales: listLocaleRules(user.id).map((l) => ({ ...l, verification: verificationLabel(l.effective.verificationStatus) })),
}));

/** Save an edited profile as a new user-owned version (version + 1, unverified). */
export const POST = route(async ({ user, req }) => {
  const input = await body(req, SaveLocaleRuleInput);
  return saveLocaleRule(user.id, input);
});
