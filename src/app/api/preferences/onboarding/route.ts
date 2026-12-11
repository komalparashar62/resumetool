import { route } from "@/lib/api";
import { completeOnboarding } from "@/lib/services/profile/preferences";

/** Mark onboarding as completed. */
export const POST = route(async ({ user }) => ({ preferences: completeOnboarding(user.id) }));
