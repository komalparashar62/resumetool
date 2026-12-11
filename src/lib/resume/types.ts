/**
 * Client-safe resume types shared by services, routes and UI.
 * The canonical structured resume is `ResumeContent` (schema.ts); every export format is generated from it.
 */
export type { ResumeContent, ResumeSection, ResumeEntry, LocaleRuleSet } from "../db/schema";

export type ResumeWarning = { code: string; message: string; entryId?: string };

export type CheckStatus = "pass" | "warn" | "fail";
export interface ValidationCheck {
  key: string;
  label: string;
  status: CheckStatus;
  critical: boolean; // a critical check that fails blocks "validated"
  detail: string;
}
export interface FormatValidation {
  format: "pdf" | "docx" | "txt";
  pageCount: number | null;
  extractedChars: number;
  checks: ValidationCheck[];
}
export interface ResumeValidation {
  checkedAt: string;
  localeCode: string;
  localeRuleVersion: number | null;
  formats: FormatValidation[];
  blockingClaims: ResumeWarning[];
  criticalFailures: { format: string; key: string; detail: string }[];
  passed: boolean;
  [key: string]: unknown;
}

export interface ResumeDiff {
  baseVersionId: string | null;
  added: { entryId: string; section: string; text: string }[];
  removed: { entryId: string; section: string; text: string }[];
  reworded: { entryId: string; section: string; before: string; after: string }[];
  unchanged: number;
  [key: string]: unknown;
}

export type ClaimVerdict = "supported" | "partial" | "unsupported";
export interface ClaimReviewResult {
  reviewedAt: string;
  deterministic: ResumeWarning[];
  ai: {
    claims: { entryId: string | null; text: string; evidenceIds: string[]; verdict: ClaimVerdict; reason: string }[];
    conflicts: string[];
    blockingErrors: string[];
    model: string;
    promptVersion: string;
    isFixture: boolean;
  } | null;
  aiUnavailableReason: string | null;
  blocking: boolean;
  [key: string]: unknown;
}

export interface RecruiterSuggestion {
  id: string;
  entryId: string | null;
  originalText: string | null;
  suggestedText: string;
  rationale: string;
  evidenceIds: string[];
  /** Set when the deterministic re-check found an unsupported claim in the suggested text. */
  blockedReason: string | null;
}
export interface RecruiterPerspective {
  key: "hr_screening" | "hiring_manager" | "seniority" | "ats";
  label: string;
  strengths: string[];
  concerns: string[];
  questions: string[];
  edits: RecruiterSuggestion[];
  evidenceGaps: string[];
  confidence: "low" | "medium" | "high" | "deterministic";
  /** ATS perspective only: deterministic check summary. */
  checks?: { format: string; key: string; label: string; status: string; detail: string }[];
}

export const SECTION_TYPES = ["summary", "skills", "experience", "projects", "education", "certifications", "custom"] as const;
export const RESUME_STATUSES = ["draft", "validated", "ready", "submitted"] as const;
