import { route } from "@/lib/api";
import { googleStatus } from "@/lib/services/integrations/google";
import { adzunaStatus, smtpStatus } from "@/lib/services/integrations/connections";
import { getUserSettings } from "@/lib/services/settings";

/** Status of optional integrations. Never includes secrets or tokens (masked values only). */
export const GET = route(async ({ user }) => {
  const s = getUserSettings(user.id);
  return {
    google: googleStatus(user.id),
    smtp: smtpStatus(user.id),
    adzuna: adzunaStatus(user.id),
    optIns: { schedulerOptIn: s.schedulerOptIn === true, emailAlertsOptIn: s.emailAlertsOptIn === true, periodicEmailSyncOptIn: s.periodicEmailSyncOptIn === true },
  };
});
