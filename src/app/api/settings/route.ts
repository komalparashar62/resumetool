import { route, body, z } from "@/lib/api";
import { getUserSettings, updateUserSettings, getScoringConfig } from "@/lib/services/settings";

export const GET = route(async ({ user }) => ({ settings: getUserSettings(user.id), scoring: getScoringConfig(user.id) }));

const Patch = z.object({
  scoring: z
    .object({
      weights: z.object({ mandatory: z.number().min(0).max(10), preferred: z.number().min(0).max(10), unclear: z.number().min(0).max(10) }).optional(),
      criticalMultiplier: z.number().min(1).max(5).optional(),
      thresholds: z.object({ strong: z.number().min(0).max(100), stretch: z.number().min(0).max(100), coverageWarning: z.number().min(0).max(100) }).optional(),
    })
    .optional(),
  ai: z.object({ dailyCostLimitUsd: z.number().min(0).max(1000).optional(), maxTokens: z.number().int().min(1000).max(128000).optional(), effort: z.enum(["low", "medium", "high"]).optional() }).optional(),
  exportFilenameTemplate: z.string().max(120).optional(),
  defaultPrepDays: z.number().int().min(1).max(60).optional(),
  emailAlertsOptIn: z.boolean().optional(),
  schedulerOptIn: z.boolean().optional(),
  periodicEmailSyncOptIn: z.boolean().optional(),
  sensitiveTerms: z.array(z.string().max(100)).max(200).optional(),
});
export const PATCH = route(async ({ user, req }) => {
  const patch = await body(req, Patch);
  const current = getUserSettings(user.id);
  const merged = { ...patch, scoring: patch.scoring ? { ...current.scoring, ...patch.scoring } : current.scoring, ai: patch.ai ? { ...current.ai, ...patch.ai } : current.ai };
  return { settings: updateUserSettings(user.id, merged) };
});
