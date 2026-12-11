import { route, body, z } from "@/lib/api";
import { schedulerStatus } from "@/lib/services/scheduler";
import { updateUserSettings } from "@/lib/services/settings";
import { audit } from "@/lib/audit";
import { initialNextRun } from "@/lib/discover/schedule";
import { getDb, schema } from "@/lib/db";
import { and, eq } from "drizzle-orm";

/** Scheduler status: opt-ins, last/next runs, recent errors and a note that work runs only while CareerOS is running. */
export const GET = route(async ({ user }) => schedulerStatus(user.id));

const Patch = z.object({ schedulerOptIn: z.boolean().optional(), emailAlertsOptIn: z.boolean().optional(), periodicEmailSyncOptIn: z.boolean().optional() });

/** Explicit opt-in / opt-out for scheduled searches, email alerts and periodic Gmail sync. */
export const PATCH = route(async ({ user, req }) => {
  const input = await body(req, Patch);
  const patch = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  updateUserSettings(user.id, patch);
  if (input.schedulerOptIn === true) {
    // Re-anchor next runs so searches enabled earlier do not all fire at once with stale dates.
    const db = getDb();
    const now = new Date();
    for (const s of db.select().from(schema.savedSearches).where(and(eq(schema.savedSearches.userId, user.id), eq(schema.savedSearches.schedulerEnabled, true))).all()) {
      db.update(schema.savedSearches).set({ nextRunAt: initialNextRun(s.cadence, s.lastRunAt, now) }).where(eq(schema.savedSearches.id, s.id)).run();
    }
  }
  audit(user.id, "settings.scheduling_opt_in", "preferences", user.id, patch);
  return schedulerStatus(user.id);
});
