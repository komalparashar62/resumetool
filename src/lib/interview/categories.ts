/** Interview question categories and prep-task categories (pure; safe for client components). */
export const QUESTION_CATEGORIES = [
  { key: "hr", label: "HR / recruiter screen" },
  { key: "behavioural", label: "Behavioural" },
  { key: "product_strategy", label: "Product strategy" },
  { key: "discovery", label: "Discovery" },
  { key: "prioritisation", label: "Prioritisation" },
  { key: "execution", label: "Execution" },
  { key: "analytics", label: "Analytics and metrics" },
  { key: "technical_api", label: "Technical / API" },
  { key: "leadership", label: "Leadership" },
  { key: "company_specific", label: "Company-specific case" },
] as const;

export type QuestionCategory = (typeof QUESTION_CATEGORIES)[number]["key"];
export const QUESTION_CATEGORY_KEYS = QUESTION_CATEGORIES.map((c) => c.key) as string[];

export function categoryLabel(key: string) {
  return QUESTION_CATEGORIES.find((c) => c.key === key)?.label ?? key;
}

export const TASK_CATEGORIES = [
  { key: "company_research", label: "Company research" },
  { key: "story_review", label: "Story review" },
  { key: "case", label: "Role-specific case" },
  { key: "metrics", label: "Metrics practice" },
  { key: "practice", label: "Practice" },
  { key: "readiness", label: "Readiness check" },
  { key: "other", label: "Other" },
] as const;

export function taskCategoryLabel(key: string | null | undefined) {
  return TASK_CATEGORIES.find((c) => c.key === key)?.label ?? key ?? "Other";
}

export const ROUND_TYPES = ["recruiter_screen", "hiring_manager", "product_case", "technical", "behavioural", "panel", "executive", "take_home", "other"] as const;
