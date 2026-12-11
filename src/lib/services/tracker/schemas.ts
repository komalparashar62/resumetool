/** Zod request schemas for tracker, analytics and offers routes. */
import { z } from "zod";
import { CHANNEL_VALUES, INTERVIEW_STATUSES, OFFER_FREQUENCIES } from "./constants";

const JOB_STATUS_VALUES = ["saved", "analysed", "preparing", "ready", "applied", "screening", "interviewing", "offer", "rejected", "withdrawn", "accepted", "closed"] as const;
const optStr = (max = 5000) => z.string().max(max).nullable().optional();
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?$/, "Use YYYY-MM-DDTHH:mm")
  .nullable()
  .optional();

export const StatusChangeBody = z.object({
  status: z.enum(JOB_STATUS_VALUES),
  applicationId: z.string().nullable().optional(),
  reason: optStr(1000),
  occurredAtLocal: localDateTime,
  timezone: optStr(80),
  note: optStr(2000),
});

export const CreateAttemptBody = z.object({
  jobId: z.string().min(1),
  channel: z.enum(CHANNEL_VALUES).nullable().optional(),
  source: optStr(300),
  notes: optStr(),
});

export const ApplicationPatchBody = z.object({
  channel: z.enum(CHANNEL_VALUES).nullable().optional(),
  source: optStr(300),
  notes: optStr(20000),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal("")),
  recruiterContactId: z.string().nullable().optional(),
  researchVersionId: z.string().nullable().optional(),
  interviewPlanId: z.string().nullable().optional(),
  jdVersionId: z.string().nullable().optional(),
  archived: z.boolean().optional(),
});

export const MarkAppliedBody = z.object({
  channel: z.enum(CHANNEL_VALUES),
  source: optStr(300),
  dateUnknown: z.boolean().optional(),
  appliedAtLocal: localDateTime,
  timezone: optStr(80),
  outsideTool: z.boolean().optional(),
  exportId: z.string().nullable().optional(),
  notes: optStr(),
});

export const TimelineEventBody = z.object({
  applicationId: z.string().nullable().optional(),
  type: z.enum(["note", "response"]),
  text: z.string().min(1).max(10000),
  responseKind: optStr(60),
  occurredAtLocal: localDateTime,
  timezone: optStr(80),
});

const interviewFields = {
  roundName: z.string().min(1).max(200),
  roundType: optStr(60),
  scheduledLocal: localDateTime.or(z.literal("")),
  timezone: optStr(80),
  durationMinutes: z.number().int().min(1).max(24 * 60).nullable().optional(),
  location: optStr(1000),
  status: z.enum(INTERVIEW_STATUSES).optional(),
  outcome: optStr(60),
  notes: optStr(20000),
  setStatusInterviewing: z.boolean().optional(),
};
export const InterviewCreateBody = z.object({ jobId: z.string().min(1), applicationId: z.string().nullable().optional(), ...interviewFields });
export const InterviewPatchBody = z.object(interviewFields).partial();

const contactFields = {
  name: z.string().min(1).max(200),
  role: optStr(200),
  email: optStr(320),
  linkedinUrl: optStr(1000),
  origin: z.enum(["user", "sourced"]).optional(),
  sourceUrl: optStr(2000),
  notes: optStr(10000),
  jobId: z.string().nullable().optional(),
  companyId: z.string().nullable().optional(),
};
export const ContactCreateBody = z.object(contactFields);
export const ContactPatchBody = z.object(contactFields).partial();

export const SavedFilterBody = z.object({ name: z.string().min(1).max(120), filters: z.record(z.string(), z.unknown()) });

const money = z.number().finite().min(0).nullable().optional();
const offerFields = {
  jobId: z.string().nullable().optional(),
  applicationId: z.string().nullable().optional(),
  label: z.string().min(1).max(200),
  baseSalary: money,
  currency: optStr(3),
  frequency: z.enum(OFFER_FREQUENCIES).optional(),
  hoursPerWeek: z.number().positive().max(168).nullable().optional(),
  bonus: z
    .object({ type: z.enum(["fixed", "percent", "none"]), value: z.number().finite().min(0).nullable(), guaranteed: z.boolean(), note: optStr(1000) })
    .nullable()
    .optional(),
  equity: z
    .object({ description: optStr(2000), estimatedAnnualValue: z.number().finite().min(0).nullable(), vesting: optStr(1000) })
    .nullable()
    .optional(),
  benefits: optStr(),
  leaveDays: z.number().min(0).max(366).nullable().optional(),
  workModel: optStr(200),
  probation: optStr(500),
  notice: optStr(500),
  relocation: optStr(2000),
  visa: optStr(2000),
  deadline: optStr(40),
  notes: optStr(20000),
  netEstimate: z
    .object({ value: z.number().finite().nullable(), currency: optStr(3), note: optStr(1000) })
    .nullable()
    .optional(),
  setStatusOffer: z.boolean().optional(),
};
export const OfferCreateBody = z.object(offerFields);
export const OfferPatchBody = z.object(offerFields).partial();

const factor = z.object({ key: z.string().min(1).max(60), label: z.string().min(1).max(120), weight: z.number().finite().min(0).max(100) });
const compareFields = {
  offerIds: z.array(z.string()).min(2, "Choose at least two offers").max(10),
  baseCurrency: z.string().length(3),
  factors: z.array(factor).max(30),
  ratings: z.record(z.string(), z.record(z.string(), z.number().min(1).max(5).nullable())),
  manualRates: z.record(z.string(), z.object({ rate: z.number().positive(), asOf: z.string(), note: optStr(300) })).optional(),
  assumptions: z
    .object({ notes: optStr(10000), variablePayoutPercent: z.record(z.string(), z.number().min(0).max(1000).nullable()).optional() })
    .optional(),
};
export const CompareBody = z.object(compareFields);
export const ScenarioCreateBody = z.object({ name: z.string().min(1).max(200), ...compareFields });
export const ScenarioPatchBody = z.object({ name: z.string().min(1).max(200), ...compareFields }).partial();

export const NegotiationBody = z.object({ marketNotes: optStr(20000), contractText: optStr(60000), goals: optStr(5000) });
