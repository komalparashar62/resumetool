import { route } from "@/lib/api";
import { exportAccount } from "@/lib/services/admin/privacy";
import { audit } from "@/lib/audit";

export const GET = route(async ({ user }) => {
  const data = exportAccount(user.id);
  audit(user.id, "account.exported");
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="careeros-export-${new Date().toISOString().slice(0, 10)}.json"`, "Cache-Control": "private, no-store" },
  });
});
