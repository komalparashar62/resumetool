import { route, body, z } from "@/lib/api";
import { getConnection, smtpStatus, upsertConnection, deleteConnection } from "@/lib/services/integrations/connections";
import { badRequest } from "@/lib/errors";
import { audit } from "@/lib/audit";

const Put = z.object({
  host: z.string().trim().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  user: z.string().trim().max(255).default(""),
  from: z.string().trim().min(3).max(255),
  alertTo: z.string().trim().email().max(255).nullable().optional().or(z.literal("").transform(() => null)),
  password: z.string().max(500).nullable().optional(),
});

export const GET = route(async ({ user }) => ({ smtp: smtpStatus(user.id) }));

/** Save SMTP settings; the password is encrypted and never returned. Leave password empty to keep the stored one. */
export const PUT = route(async ({ user, req }) => {
  const input = await body(req, Put);
  if (/^(localhost|127\.|0\.0\.0\.0|::1)/i.test(input.host) && process.env.NODE_ENV === "production" && process.env.ALLOW_LOCAL_SMTP !== "1") throw badRequest("Local SMTP hosts are disabled in production.");
  const existing = getConnection(user.id, "smtp");
  upsertConnection(user.id, {
    kind: "smtp",
    provider: "smtp",
    config: { host: input.host, port: input.port, secure: input.secure, user: input.user, from: input.from, alertTo: input.alertTo ?? null },
    ...(input.password ? { secret: input.password } : existing ? {} : { secret: null }),
    status: "untested",
    lastError: null,
  });
  audit(user.id, "integrations.smtp.saved", "provider_connection", null, { host: input.host });
  return { smtp: smtpStatus(user.id) };
});

export const DELETE = route(async ({ user }) => {
  deleteConnection(user.id, "smtp");
  audit(user.id, "integrations.smtp.removed", "provider_connection", null, {});
  return { smtp: smtpStatus(user.id) };
});
