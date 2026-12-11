import { route } from "@/lib/api";
import { getSqlite, databasePath } from "@/lib/db";
import { providerStatus } from "@/lib/services/admin/providers";
import { dataDir } from "@/lib/paths";

/** Authenticated health/status details for the Settings → Health page. */
export const GET = route(async ({ user }) => {
  const sqlite = getSqlite();
  const migrations = sqlite.prepare("select count(*) as n from __drizzle_migrations").get() as { n: number };
  const integrity = sqlite.prepare("pragma quick_check").get() as Record<string, string>;
  return {
    database: { path: databasePath(), migrationsApplied: migrations.n, integrity: Object.values(integrity)[0] },
    dataDir: dataDir(),
    node: process.version,
    providers: providerStatus(user.id),
    time: new Date().toISOString(),
  };
});
