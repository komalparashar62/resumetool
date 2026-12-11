/** Zod input schemas for discovery routes (shared, pure). */
import { z } from "zod";
import { BOARD_PROVIDERS, SENIORITY_LEVELS, SOURCE_KINDS } from "./types";

export const FiltersSchema = z.object({
  titles: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  domain: z.string().trim().max(120).nullable().optional(),
  country: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}$/, "Use a two-letter country code")
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null)),
  city: z.string().trim().max(120).nullable().optional(),
  workModels: z.array(z.enum(["remote", "hybrid", "onsite"])).optional(),
  seniority: z.array(z.enum(SENIORITY_LEVELS)).optional(),
  postedWithinDays: z.number().int().min(1).max(365).nullable().optional(),
  salaryMin: z.number().min(0).max(100_000_000).nullable().optional(),
  salaryCurrency: z.string().trim().toUpperCase().max(3).nullable().optional(),
  sponsorship: z.enum(["any", "yes", "no", "unknown", "yes_or_unknown"]).optional(),
});

export const BoardTokenSchema = z.object({
  provider: z.enum(BOARD_PROVIDERS),
  token: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/, "Board tokens are the company slug from the board URL (letters, digits, - _ .)"),
});

export const SearchInputSchema = z.object({
  query: z.string().trim().max(300).default(""),
  filters: FiltersSchema.default({}),
  sources: z.array(z.enum(SOURCE_KINDS)).min(1, "Choose at least one source").max(SOURCE_KINDS.length),
  boardTokens: z.array(BoardTokenSchema).max(50).default([]),
});

export const SavedSearchCreateSchema = SearchInputSchema.extend({
  name: z.string().trim().min(1).max(120),
  cadence: z.enum(["manual", "daily", "weekly"]).default("manual"),
  schedulerEnabled: z.boolean().default(false),
  emailAlerts: z.boolean().default(false),
});

export const SavedSearchPatchSchema = SavedSearchCreateSchema.partial();

export const ManualAddSchema = z
  .object({
    url: z.string().trim().url().max(2000).nullable().optional().or(z.literal("").transform(() => null)),
    text: z.string().max(100_000).nullable().optional(),
    title: z.string().trim().max(300).nullable().optional(),
    company: z.string().trim().max(200).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
  })
  .refine((v) => !!v.url || !!v.text?.trim(), { message: "Paste a link or a job description" });

export const DiscoveredPatchSchema = z.object({
  savedJobId: z.string().min(1).nullable().optional(),
  dismissed: z.boolean().optional(),
  isNew: z.boolean().optional(),
});
