/** Tracker constants shared by server validation and client components (no server-only imports). */

export const CHANNELS = [
  { value: "company_site", label: "Company careers site" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "referral", label: "Referral" },
  { value: "recruiter", label: "Recruiter" },
  { value: "email", label: "Email" },
  { value: "job_board", label: "Job board" },
  { value: "other", label: "Other" },
] as const;
export const CHANNEL_VALUES = CHANNELS.map((c) => c.value) as [string, ...string[]];
export const CHANNEL_LABEL: Record<string, string> = Object.fromEntries(CHANNELS.map((c) => [c.value, c.label]));

export const ROUND_TYPES = [
  { value: "recruiter_screen", label: "Recruiter screen" },
  { value: "phone_screen", label: "Phone screen" },
  { value: "hiring_manager", label: "Hiring manager" },
  { value: "technical", label: "Technical" },
  { value: "case", label: "Case / exercise" },
  { value: "take_home", label: "Take-home" },
  { value: "panel", label: "Panel" },
  { value: "onsite", label: "Onsite / loop" },
  { value: "final", label: "Final round" },
  { value: "other", label: "Other" },
] as const;
export const ROUND_TYPE_VALUES = ROUND_TYPES.map((r) => r.value) as [string, ...string[]];
export const ROUND_TYPE_LABEL: Record<string, string> = Object.fromEntries(ROUND_TYPES.map((r) => [r.value, r.label]));

export const INTERVIEW_STATUSES = ["scheduled", "completed", "cancelled"] as const;
export const INTERVIEW_OUTCOMES = [
  { value: "pending", label: "Pending" },
  { value: "advanced", label: "Advanced" },
  { value: "not_advanced", label: "Not advanced" },
  { value: "offer", label: "Led to offer" },
  { value: "unknown", label: "Unknown" },
] as const;

/** Statuses before an application is submitted. */
export const PRE_APPLIED_STATUSES = ["saved", "analysed", "preparing", "ready"] as const;
export const TERMINAL_STATUSES = ["rejected", "withdrawn", "accepted", "closed"] as const;

export const EVENT_LABEL: Record<string, string> = {
  status_change: "Status changed",
  reopen: "Reopened",
  applied: "Marked applied",
  note: "Note",
  response: "Response received",
  interview: "Interview",
  offer: "Offer",
  follow_up: "Follow-up",
  outreach_sent: "Outreach sent",
  artifact: "Artifact",
};

export const RESPONSE_KINDS = [
  { value: "acknowledgement", label: "Acknowledgement" },
  { value: "screening_invite", label: "Screening / interview invite" },
  { value: "rejection", label: "Rejection" },
  { value: "request_for_info", label: "Request for information" },
  { value: "other", label: "Other" },
] as const;

export const OFFER_FREQUENCIES = ["annual", "monthly", "hourly"] as const;
