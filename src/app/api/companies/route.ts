import { route } from "@/lib/api";
import { listCompanies } from "@/lib/services/research";

export const GET = route(async ({ user }) => ({ companies: listCompanies(user.id) }));
