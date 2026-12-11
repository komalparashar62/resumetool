import { route } from "@/lib/api";
import { countriesOverview } from "@/lib/services/countries";

export const GET = route(async ({ user }) => countriesOverview(user.id));
