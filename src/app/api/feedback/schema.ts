import { z } from "@/lib/api";
import { OUTCOMES } from "@/lib/services/feedback";

export const FeedbackBody = z.object({
  jobId: z.string().nullable().optional(),
  applicationId: z.string().nullable().optional(),
  interviewId: z.string().nullable().optional(),
  round: z.string().max(200).nullable().optional(),
  date: z.string().max(40).nullable().optional(),
  questions: z.array(z.object({ question: z.string().max(2000), answer: z.string().max(10000).nullable() })).max(50).optional(),
  employerFeedback: z.string().max(10000).nullable().optional(),
  userReflection: z.string().max(10000).nullable().optional(),
  outcome: z.enum(OUTCOMES).nullable().optional(),
  lessons: z.string().max(10000).nullable().optional(),
});
