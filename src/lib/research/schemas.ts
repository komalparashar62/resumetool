/** Shared request schemas for research/interview/country/teardown routes (pure). */
import { z } from "zod";

export const PastedSourceSchema = z.object({
  url: z.string().trim().max(2000).nullable().optional(),
  title: z.string().trim().max(300).nullable().optional(),
  text: z.string().trim().min(1, "Paste the source text").max(50000),
});
export const PastedSourcesSchema = z.array(PastedSourceSchema).max(10).optional();

export const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
