import { route } from "@/lib/api";
import { sendSmtpTest } from "@/lib/services/integrations/smtp";
import { smtpStatus } from "@/lib/services/integrations/connections";

/** Send a test email to the user's own alert address. */
export const POST = route(async ({ user }) => {
  const r = await sendSmtpTest(user.id);
  return { sent: true, to: r.to, smtp: smtpStatus(user.id) };
});
