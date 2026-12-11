import { route } from "@/lib/api";
import { testConnection } from "@/lib/services/admin/providers";

export const POST = route<{ provider: string }>(async ({ user, params }) => testConnection(user.id, params.provider));
