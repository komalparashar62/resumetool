import { z } from "@/lib/api";

export const AnswerBody = z.object({
  question: z.string().min(1).max(2000),
  answer: z.string().max(20000),
  tags: z.array(z.string().max(50)).max(30).optional(),
  evidenceIds: z.array(z.string()).max(50).optional(),
  jobId: z.string().nullable().optional(),
  isTemplate: z.boolean().optional(),
});
