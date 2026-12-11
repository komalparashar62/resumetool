import { route } from "@/lib/api";
import { listPlans } from "@/lib/services/interview";

export const GET = route(async ({ user }) => ({ plans: listPlans(user.id) }));
