/**
 * CareerOS database schema (SQLite via Drizzle ORM).
 *
 * Conventions
 * - Every user-owned table has `userId` referencing users.id with ON DELETE CASCADE.
 * - IDs are UUID strings (crypto.randomUUID()).
 * - Timestamps are ISO-8601 UTC strings. Original time zones are stored separately where relevant.
 * - JSON columns use text({ mode: "json" }).
 * - Approval status for profile facts: draft | approved | rejected | archived.
 *   Only `approved` records may be used as facts by AI generation.
 * - Generated artifacts record model + promptVersion and a `stale` flag.
 */
import { sqliteTable, text, integer, real, index, uniqueIndex } from "drizzle-orm/sqlite-core";

const id = () => text("id").primaryKey();
const userRef = () =>
  text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });
const createdAt = () => text("created_at").notNull();
const updatedAt = () => text("updated_at").notNull();
const json = <T>(name: string) => text(name, { mode: "json" }).$type<T>();
const bool = (name: string) => integer(name, { mode: "boolean" });

export type ApprovalStatus = "draft" | "approved" | "rejected" | "archived";
export type FactSource = "import" | "manual" | "ai" | "mining" | "feedback" | "chat" | "seed";
export type TaskStatus = "not_started" | "queued" | "running" | "succeeded" | "partial" | "failed" | "stale" | "cancelled";
export type JobStatus =
  | "saved"
  | "analysed"
  | "preparing"
  | "ready"
  | "applied"
  | "screening"
  | "interviewing"
  | "offer"
  | "rejected"
  | "withdrawn"
  | "accepted"
  | "closed";

// ───────────────────────────── Accounts & settings ─────────────────────────────

export const users = sqliteTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = sqliteTable(
  "sessions",
  {
    id: id(), // sha256 of the cookie token
    userId: userRef(),
    expiresAt: text("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export interface WorkAuthorisation {
  country: string;
  status: string; // self-reported free text, e.g. "Citizen", "Needs sponsorship", "Unknown"
}
export interface UserSettings {
  scoring?: {
    weights?: { mandatory: number; preferred: number; unclear: number };
    criticalMultiplier?: number;
    thresholds?: { strong: number; stretch: number; coverageWarning: number };
  };
  ai?: { dailyCostLimitUsd?: number; maxTokens?: number; effort?: "low" | "medium" | "high" };
  exportFilenameTemplate?: string; // e.g. "{name}_{company}_{role}_{locale}"
  defaultPrepDays?: number;
  emailAlertsOptIn?: boolean;
  schedulerOptIn?: boolean;
  periodicEmailSyncOptIn?: boolean;
  sensitiveTerms?: string[];
}

export const preferences = sqliteTable("preferences", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  targetRoles: json<string[]>("target_roles").notNull().default([]),
  industries: json<string[]>("industries").notNull().default([]),
  countries: json<string[]>("countries").notNull().default([]),
  languages: json<string[]>("languages").notNull().default([]),
  compensationMin: real("compensation_min"),
  compensationCurrency: text("compensation_currency"),
  compensationNotes: text("compensation_notes"),
  workAuthorisation: json<WorkAuthorisation[]>("work_authorisation").notNull().default([]),
  noticePeriod: text("notice_period"),
  workModel: text("work_model"), // remote | hybrid | onsite | flexible | unknown
  relocationPriorities: text("relocation_priorities"),
  uiLocale: text("ui_locale").notNull().default("en"),
  timezone: text("timezone"),
  settings: json<UserSettings>("settings").notNull().default({}),
  onboardingCompletedAt: text("onboarding_completed_at"),
  updatedAt: updatedAt(),
});

export const providerConnections = sqliteTable(
  "provider_connections",
  {
    id: id(),
    userId: userRef(),
    kind: text("kind").notNull(), // ai | search | jobs | google | smtp
    provider: text("provider").notNull(), // anthropic | openai | groq | tavily | brave | anthropic_web_search | adzuna | google | smtp
    status: text("status").notNull().default("untested"), // untested | connected | error | revoked
    encryptedSecret: text("encrypted_secret"), // AES-256-GCM; never returned to the client
    config: json<Record<string, unknown>>("config").notNull().default({}),
    scopes: json<string[]>("scopes").notNull().default([]),
    consentAt: text("consent_at"),
    lastTestedAt: text("last_tested_at"),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("provider_user_provider_uq").on(t.userId, t.provider)],
);

// ───────────────────────────── Career profile ─────────────────────────────

export const profiles = sqliteTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  fullName: text("full_name"),
  headline: text("headline"),
  email: text("email"),
  phone: text("phone"),
  city: text("city"),
  country: text("country"),
  links: json<{ label: string; url: string }[]>("links").notNull().default([]),
  summary: text("summary"),
  updatedAt: updatedAt(),
});

const factColumns = () => ({
  status: text("status").$type<ApprovalStatus>().notNull().default("draft"),
  source: text("source").$type<FactSource>().notNull().default("manual"),
  confidence: real("confidence"), // extraction confidence 0..1 (imports / AI)
  sourceSpan: text("source_span"), // original text the field was extracted from
  uncertainFields: json<string[]>("uncertain_fields").notNull().default([]),
  approvedAt: text("approved_at"),
  archivedAt: text("archived_at"),
  revision: integer("revision").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const experiences = sqliteTable(
  "experiences",
  {
    id: id(),
    userId: userRef(),
    employer: text("employer").notNull(),
    title: text("title").notNull(), // actual designation
    employmentType: text("employment_type"), // full_time | part_time | contract | internship | freelance | other
    location: text("location"),
    startDate: text("start_date"), // YYYY-MM or YYYY-MM-DD; null = unknown
    endDate: text("end_date"),
    isCurrent: bool("is_current").notNull().default(false),
    description: text("description"),
    ...factColumns(),
  },
  (t) => [index("experiences_user_idx").on(t.userId)],
);

export const education = sqliteTable(
  "education",
  {
    id: id(),
    userId: userRef(),
    institution: text("institution").notNull(),
    degree: text("degree"),
    field: text("field"),
    startDate: text("start_date"),
    endDate: text("end_date"),
    grade: text("grade"),
    ...factColumns(),
  },
  (t) => [index("education_user_idx").on(t.userId)],
);

export const certifications = sqliteTable(
  "certifications",
  {
    id: id(),
    userId: userRef(),
    name: text("name").notNull(),
    issuer: text("issuer"),
    issuedDate: text("issued_date"),
    expiryDate: text("expiry_date"),
    credentialUrl: text("credential_url"),
    ...factColumns(),
  },
  (t) => [index("certifications_user_idx").on(t.userId)],
);

export const skills = sqliteTable(
  "skills",
  {
    id: id(),
    userId: userRef(),
    name: text("name").notNull(),
    category: text("category"), // product | technical | domain | tool | language | leadership | other
    proficiency: text("proficiency"), // only ever user-specified; never inferred from titles
    years: real("years"),
    evidenceNote: text("evidence_note"),
    ...factColumns(),
  },
  (t) => [index("skills_user_idx").on(t.userId)],
);

export type ProjectStatus = "concept" | "design" | "development" | "pilot" | "deployed" | "measured";

export const projects = sqliteTable(
  "projects",
  {
    id: id(),
    userId: userRef(),
    experienceId: text("experience_id").references(() => experiences.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    businessProblem: text("business_problem"),
    contextDomain: text("context_domain"),
    users: text("users"),
    scope: text("scope"),
    personalRole: text("personal_role"),
    ownership: text("ownership"),
    decisions: text("decisions"),
    collaboration: text("collaboration"),
    technicalInvolvement: text("technical_involvement"),
    outcome: text("outcome"),
    projectStatus: text("project_status").$type<ProjectStatus>(),
    startDate: text("start_date"),
    endDate: text("end_date"),
    confidentiality: text("confidentiality").notNull().default("internal"), // public | internal | confidential
    skillNames: json<string[]>("skill_names").notNull().default([]),
    domains: json<string[]>("domains").notNull().default([]),
    ...factColumns(),
  },
  (t) => [index("projects_user_idx").on(t.userId)],
);

/** Atomic, citable career claims (achievements, responsibilities, skill claims, facts). */
export const evidence = sqliteTable(
  "evidence",
  {
    id: id(),
    userId: userRef(),
    parentType: text("parent_type").notNull().default("general"), // experience | project | education | certification | skill | general
    parentId: text("parent_id"),
    kind: text("kind").notNull().default("achievement"), // achievement | responsibility | skill_claim | fact
    claim: text("claim").notNull(),
    metricName: text("metric_name"),
    metricValue: text("metric_value"),
    metricUnit: text("metric_unit"),
    timeframe: text("timeframe"),
    baseline: text("baseline"),
    contribution: text("contribution").notNull().default("unknown"), // individual | team | unknown
    outcomeStage: text("outcome_stage").$type<ProjectStatus>(), // the stage this claim asserts (e.g. deployed)
    supportingNote: text("supporting_note"),
    attachmentDocumentId: text("attachment_document_id"),
    skillNames: json<string[]>("skill_names").notNull().default([]),
    invalidatedReason: text("invalidated_reason"), // set when a parent record is deleted
    ...factColumns(),
  },
  (t) => [index("evidence_user_idx").on(t.userId), index("evidence_parent_idx").on(t.parentType, t.parentId)],
);

/** Immutable snapshot per evidence revision, referenced by analyses / resumes. */
export const evidenceRevisions = sqliteTable(
  "evidence_revisions",
  {
    id: id(),
    userId: userRef(),
    evidenceId: text("evidence_id").notNull(),
    revision: integer("revision").notNull(),
    snapshot: json<Record<string, unknown>>("snapshot").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("evidence_rev_idx").on(t.evidenceId)],
);

export const stories = sqliteTable(
  "stories",
  {
    id: id(),
    userId: userRef(),
    title: text("title").notNull(),
    situation: text("situation"),
    task: text("task"),
    action: text("action"),
    result: text("result"),
    evidenceIds: json<string[]>("evidence_ids").notNull().default([]),
    tags: json<string[]>("tags").notNull().default([]),
    potentialQuestions: json<string[]>("potential_questions").notNull().default([]),
    stale: bool("stale").notNull().default(false),
    ...factColumns(),
  },
  (t) => [index("stories_user_idx").on(t.userId)],
);

export const miningQuestions = sqliteTable(
  "mining_questions",
  {
    id: id(),
    userId: userRef(),
    targetType: text("target_type").notNull(), // requirement | project | experience | general
    targetId: text("target_id"),
    topicKey: text("topic_key").notNull(), // dedup key to avoid repeating answered questions
    question: text("question").notNull(),
    focus: text("focus"), // ownership | scope | outcome | baseline | challenge | skill
    answer: text("answer"),
    answerState: text("answer_state").notNull().default("unanswered"), // unanswered | answered | unknown | not_measured | skipped
    suggestedPhrasing: text("suggested_phrasing"),
    gapType: text("gap_type"), // missing_skill | missing_documentation | unknown
    draftEvidenceId: text("draft_evidence_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("mining_user_idx").on(t.userId), index("mining_topic_idx").on(t.userId, t.topicKey)],
);

export const profileImports = sqliteTable("profile_imports", {
  id: id(),
  userId: userRef(),
  documentId: text("document_id"),
  filename: text("filename"),
  mime: text("mime"),
  rawText: text("raw_text"),
  status: text("status").notNull().default("pending"), // pending | extracted | failed | reviewed
  extraction: json<Record<string, unknown>>("extraction"),
  warnings: json<string[]>("warnings").notNull().default([]),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ───────────────────────────── Jobs & analysis ─────────────────────────────

export const companies = sqliteTable(
  "companies",
  {
    id: id(),
    userId: userRef(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    domain: text("domain"),
    entityConfirmed: bool("entity_confirmed").notNull().default(false),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("companies_user_idx").on(t.userId, t.normalizedName)],
);

export interface JobMetadata {
  responsibilities?: string[];
  experienceRequired?: string | null;
  industry?: string | null;
  qualifications?: string[];
  compensation?: string | null;
  visaSponsorship?: string | null; // as stated; null = not stated
  deadline?: string | null;
  tools?: string[];
  skills?: string[];
  ambiguities?: string[];
}

export const jobs = sqliteTable(
  "jobs",
  {
    id: id(),
    userId: userRef(),
    companyId: text("company_id").references(() => companies.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    companyName: text("company_name"),
    locationText: text("location_text"),
    locations: json<string[]>("locations").notNull().default([]),
    locationConfirmed: bool("location_confirmed").notNull().default(false),
    countryCode: text("country_code"), // confirmed locale target e.g. US, UK, IN; null = generic
    workModel: text("work_model"),
    seniority: text("seniority"),
    language: text("language"),
    source: text("source").notNull().default("paste"), // paste | url | discover
    sourceUrl: text("source_url"),
    canonicalUrl: text("canonical_url"),
    contentHash: text("content_hash"),
    status: text("status").$type<JobStatus>().notNull().default("saved"),
    statusChangedAt: text("status_changed_at"),
    duplicateOfJobId: text("duplicate_of_job_id"),
    duplicateDecision: text("duplicate_decision"), // retained_distinct | merged | null
    currentJdVersionId: text("current_jd_version_id"),
    metadata: json<JobMetadata>("metadata").notNull().default({}),
    analysisStatus: text("analysis_status").$type<TaskStatus>().notNull().default("not_started"),
    resumeStatus: text("resume_status").$type<TaskStatus>().notNull().default("not_started"),
    researchStatus: text("research_status").$type<TaskStatus>().notNull().default("not_started"),
    prepStatus: text("prep_status").$type<TaskStatus>().notNull().default("not_started"),
    archivedAt: text("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("jobs_user_idx").on(t.userId), index("jobs_canonical_idx").on(t.userId, t.canonicalUrl), index("jobs_hash_idx").on(t.userId, t.contentHash)],
);

export const jdVersions = sqliteTable(
  "jd_versions",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    rawText: text("raw_text").notNull(),
    sourceUrl: text("source_url"),
    retrievedAt: text("retrieved_at"),
    contentHash: text("content_hash").notNull(),
    language: text("language"),
    createdAt: createdAt(),
  },
  (t) => [index("jd_versions_job_idx").on(t.jobId)],
);

export type MandatoryState = "mandatory" | "preferred" | "unclear";

export const requirements = sqliteTable(
  "requirements",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    jdVersionId: text("jd_version_id")
      .notNull()
      .references(() => jdVersions.id, { onDelete: "cascade" }),
    spanStart: integer("span_start"), // offsets into jd_versions.raw_text; null if not locatable
    spanEnd: integer("span_end"),
    quote: text("quote"),
    term: text("term").notNull(),
    normalizedTerm: text("normalized_term").notNull(),
    category: text("category").notNull(), // skill | tool | experience | responsibility | qualification | language | location | work_authorisation | licence | domain | soft_skill | other
    mandatoryState: text("mandatory_state").$type<MandatoryState>().notNull(),
    priority: text("priority").notNull().default("medium"), // high | medium | low
    critical: bool("critical").notNull().default(false),
    isHardCondition: bool("is_hard_condition").notNull().default(false), // eligibility condition
    rationale: text("rationale"),
    dedupKey: text("dedup_key").notNull(),
    origin: text("origin").notNull().default("ai"), // ai | user
    userCorrected: bool("user_corrected").notNull().default(false),
    excluded: bool("excluded").notNull().default(false), // user removed from scoring
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("requirements_job_idx").on(t.jobId), index("requirements_jdv_idx").on(t.jdVersionId)],
);

export interface EligibilityItem {
  requirementId: string | null;
  condition: string;
  type: string; // experience | location | work_authorisation | language | licence | other
  state: "meets" | "does_not_meet" | "unknown" | "not_applicable";
  nonNegotiable: boolean;
  evidenceIds: string[];
  explanation: string;
  userOverride?: boolean;
}
export interface RedFlag {
  text: string;
  quote: string | null;
  spanStart: number | null;
  spanEnd: number | null;
  kind: "explicit" | "interpretation";
  explanation: string;
}
export interface KeywordCoverage {
  percent: number | null;
  matched: number;
  total: number;
  mandatory: { matched: number; total: number };
  preferred: { matched: number; total: number };
  terms: { term: string; mandatoryState: string; inResume: boolean }[];
  resumeVersionId: string | null;
}

export const analysisVersions = sqliteTable(
  "analysis_versions",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    jdVersionId: text("jd_version_id")
      .notNull()
      .references(() => jdVersions.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    evidenceRevisionIds: json<string[]>("evidence_revision_ids").notNull().default([]),
    evidenceIds: json<string[]>("evidence_ids").notNull().default([]),
    config: json<Record<string, unknown>>("config").notNull().default({}),
    fitScore: real("fit_score"), // null = not enough evidence
    assessmentCoverage: real("assessment_coverage"),
    keywordCoverage: json<KeywordCoverage | null>("keyword_coverage"),
    eligibility: json<EligibilityItem[]>("eligibility").notNull().default([]),
    recommendation: text("recommendation"),
    recommendationReason: text("recommendation_reason"),
    strengths: json<string[]>("strengths").notNull().default([]),
    gaps: json<string[]>("gaps").notNull().default([]),
    unknowns: json<string[]>("unknowns").notNull().default([]),
    preferenceFit: json<{ factor: string; job: string | null; preference: string | null; state: string }[]>("preference_fit").notNull().default([]),
    redFlags: json<RedFlag[]>("red_flags").notNull().default([]),
    model: text("model"),
    promptVersion: text("prompt_version"),
    stale: bool("stale").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("analysis_job_idx").on(t.jobId)],
);

export type MatchState = "supported" | "partial" | "none" | "unknown" | "contradicted";

export const matches = sqliteTable(
  "matches",
  {
    id: id(),
    userId: userRef(),
    analysisVersionId: text("analysis_version_id")
      .notNull()
      .references(() => analysisVersions.id, { onDelete: "cascade" }),
    requirementId: text("requirement_id")
      .notNull()
      .references(() => requirements.id, { onDelete: "cascade" }),
    state: text("state").$type<MatchState>().notNull(),
    evidenceIds: json<string[]>("evidence_ids").notNull().default([]),
    rationale: text("rationale"),
    gapType: text("gap_type"), // missing_skill | missing_documentation | null
    userOverride: bool("user_override").notNull().default(false),
  },
  (t) => [index("matches_analysis_idx").on(t.analysisVersionId)],
);

// ───────────────────────────── Resumes ─────────────────────────────

export interface LocaleRuleSet {
  pageSize: "A4" | "LETTER";
  lengthPages: { min: number; max: number };
  spelling: "en-US" | "en-GB" | "en-CA" | "en-AU" | "en-IN" | "other";
  dateFormat: string; // e.g. "MMM YYYY", "MM/YYYY"
  sectionLabels: Record<string, string>;
  contactConventions: string;
  photo: "omit" | "optional" | "common";
  personalData: { dateOfBirth: "omit" | "optional"; maritalStatus: "omit" | "optional"; nationality: "omit" | "optional"; fullAddress: "omit" | "optional" };
  notes: string[];
}

export const localeRules = sqliteTable(
  "locale_rules",
  {
    id: id(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }), // null = system default
    code: text("code").notNull(), // US | UK | CA | DE | AE | SG | AU | IN | NL | GENERIC
    name: text("name").notNull(),
    version: integer("version").notNull(),
    rules: json<LocaleRuleSet>("rules").notNull(),
    sources: json<{ title: string; url: string; reviewedAt: string | null }[]>("sources").notNull().default([]),
    verificationStatus: text("verification_status").notNull().default("unverified"), // unverified | user_reviewed | verified
    reviewedAt: text("reviewed_at"),
    isActive: bool("is_active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("locale_rules_code_idx").on(t.code, t.userId)],
);

export interface ResumeEntry {
  id: string;
  text: string;
  evidenceIds: string[];
  requirementIds: string[];
  manual?: boolean; // user-edited; regeneration must not overwrite unless accepted
}
export interface ResumeSection {
  id: string;
  type: "contact" | "summary" | "skills" | "experience" | "projects" | "education" | "certifications" | "custom";
  title: string;
  // For experience/projects/education, `items` group entries under a heading.
  items: {
    id: string;
    heading: string; // e.g. job title
    subheading?: string | null; // e.g. employer · location
    dates?: string | null;
    sourceId?: string | null; // experience/project/education id
    entries: ResumeEntry[];
  }[];
}
export interface ResumeContent {
  contact: { name: string; email: string | null; phone: string | null; location: string | null; links: { label: string; url: string }[] };
  sections: ResumeSection[];
}

export const resumeVersions = sqliteTable(
  "resume_versions",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    parentVersionId: text("parent_version_id"),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    localeCode: text("locale_code").notNull().default("GENERIC"),
    localeRuleId: text("locale_rule_id"),
    localeRuleVersion: integer("locale_rule_version"),
    templateId: text("template_id").notNull().default("ats-single-column"),
    status: text("status").notNull().default("draft"), // draft | validated | ready | submitted
    content: json<ResumeContent>("content").notNull(),
    diff: json<Record<string, unknown>>("diff"),
    warnings: json<{ code: string; message: string; entryId?: string }[]>("warnings").notNull().default([]),
    claimReview: json<Record<string, unknown>>("claim_review"),
    validation: json<Record<string, unknown>>("validation"),
    source: text("source").notNull().default("generated"), // generated | manual | restored | regenerated | locale_change
    analysisVersionId: text("analysis_version_id"),
    evidenceIds: json<string[]>("evidence_ids").notNull().default([]),
    evidenceRevisionIds: json<string[]>("evidence_revision_ids").notNull().default([]),
    model: text("model"),
    promptVersion: text("prompt_version"),
    manualException: text("manual_exception"), // label when user marks Ready despite unvalidated checks
    stale: bool("stale").notNull().default(false),
    approvedAt: text("approved_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("resume_versions_user_idx").on(t.userId), index("resume_versions_job_idx").on(t.jobId)],
);

export const resumeExports = sqliteTable(
  "resume_exports",
  {
    id: id(),
    userId: userRef(),
    resumeVersionId: text("resume_version_id")
      .notNull()
      .references(() => resumeVersions.id, { onDelete: "cascade" }),
    format: text("format").notNull(), // pdf | docx | txt
    filename: text("filename").notNull(),
    filePath: text("file_path").notNull(),
    fileHash: text("file_hash").notNull(),
    size: integer("size").notNull(),
    validated: bool("validated").notNull().default(false),
    validation: json<Record<string, unknown>>("validation"),
    localeRuleVersion: integer("locale_rule_version"),
    createdAt: createdAt(),
  },
  (t) => [index("resume_exports_rv_idx").on(t.resumeVersionId)],
);

export const resumeReviews = sqliteTable("resume_reviews", {
  id: id(),
  userId: userRef(),
  resumeVersionId: text("resume_version_id")
    .notNull()
    .references(() => resumeVersions.id, { onDelete: "cascade" }),
  perspectives: json<Record<string, unknown>[]>("perspectives").notNull().default([]),
  appliedSuggestionIds: json<string[]>("applied_suggestion_ids").notNull().default([]),
  model: text("model"),
  promptVersion: text("prompt_version"),
  createdAt: createdAt(),
});

// ───────────────────────────── Research & sources ─────────────────────────────

/** A retrieved or user-supplied source. URLs only ever come from real retrieval or user input. */
export const sources = sqliteTable(
  "sources",
  {
    id: id(),
    userId: userRef(),
    url: text("url"),
    title: text("title"),
    publisher: text("publisher"),
    publishedAt: text("published_at"),
    retrievedAt: text("retrieved_at").notNull(),
    origin: text("origin").notNull(), // search | fetch | user | api
    snippet: text("snippet"),
    contentExcerpt: text("content_excerpt"),
    contentHash: text("content_hash"),
    isFixture: bool("is_fixture").notNull().default(false), // test fixtures only, never shown as live
    createdAt: createdAt(),
  },
  (t) => [index("sources_user_idx").on(t.userId)],
);

export interface Finding {
  id: string;
  section: string;
  claim: string;
  sourceIds: string[];
  type: "fact" | "opinion" | "estimate" | "unverified";
  confidence: "high" | "medium" | "low";
  eventDate?: string | null;
  conflictsWith?: string[];
  stale?: boolean;
}

export const researchVersions = sqliteTable(
  "research_versions",
  {
    id: id(),
    userId: userRef(),
    companyId: text("company_id").references(() => companies.id, { onDelete: "cascade" }),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
    version: integer("version").notNull(),
    status: text("status").$type<TaskStatus>().notNull(),
    findings: json<Finding[]>("findings").notNull().default([]),
    sourceIds: json<string[]>("source_ids").notNull().default([]),
    unknowns: json<string[]>("unknowns").notNull().default([]),
    conflicts: json<{ description: string; findingIds: string[] }[]>("conflicts").notNull().default([]),
    manualNotes: text("manual_notes"),
    error: text("error"),
    model: text("model"),
    promptVersion: text("prompt_version"),
    createdAt: createdAt(),
  },
  (t) => [index("research_company_idx").on(t.companyId)],
);

// ───────────────────────────── Interview preparation ─────────────────────────────

export const interviewPlans = sqliteTable(
  "interview_plans",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    analysisVersionId: text("analysis_version_id"),
    researchVersionId: text("research_version_id"),
    interviewDate: text("interview_date"),
    hoursPerDay: real("hours_per_day"),
    rounds: json<{ id: string; name: string; type: string; reported: boolean; date?: string | null }[]>("rounds").notNull().default([]),
    extras: json<Record<string, unknown>>("extras").notNull().default({}), // intro, motivation, questions to ask, comp prep, revision summary
    status: text("status").$type<TaskStatus>().notNull().default("not_started"),
    stale: bool("stale").notNull().default(false),
    model: text("model"),
    promptVersion: text("prompt_version"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("interview_plans_job_idx").on(t.jobId)],
);

export const interviewQuestions = sqliteTable(
  "interview_questions",
  {
    id: id(),
    userId: userRef(),
    planId: text("plan_id").references(() => interviewPlans.id, { onDelete: "cascade" }),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    category: text("category").notNull(),
    question: text("question").notNull(),
    intent: text("intent"),
    evidenceIds: json<string[]>("evidence_ids").notNull().default([]),
    storyIds: json<string[]>("story_ids").notNull().default([]),
    answerOutline: text("answer_outline"),
    followups: json<string[]>("followups").notNull().default([]),
    rubric: json<string[]>("rubric").notNull().default([]),
    gaps: json<string[]>("gaps").notNull().default([]),
    isHypothetical: bool("is_hypothetical").notNull().default(false),
    userAnswer: text("user_answer"),
    status: text("status").notNull().default("draft"),
    source: text("source").notNull().default("ai"), // ai | user | feedback | mock
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("interview_questions_plan_idx").on(t.planId)],
);

export const prepTasks = sqliteTable(
  "prep_tasks",
  {
    id: id(),
    userId: userRef(),
    planId: text("plan_id").references(() => interviewPlans.id, { onDelete: "set null" }),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    taskKey: text("task_key"), // stable key so plan regeneration preserves completion
    title: text("title").notNull(),
    description: text("description"),
    category: text("category"), // company_research | story_review | case | metrics | readiness | practice | learning | other
    dayIndex: integer("day_index"),
    dueDate: text("due_date"),
    completedAt: text("completed_at"),
    origin: text("origin").notNull().default("plan"), // plan | mock | feedback | manual | learning
    isInferred: bool("is_inferred").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("prep_tasks_job_idx").on(t.jobId)],
);

// ───────────────────────────── Tracker ─────────────────────────────

export const applications = sqliteTable(
  "applications",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    attemptNo: integer("attempt_no").notNull().default(1),
    isPrimary: bool("is_primary").notNull().default(true),
    status: text("status").$type<JobStatus>().notNull().default("saved"),
    channel: text("channel"), // company_site | linkedin | referral | recruiter | email | job_board | other
    source: text("source"),
    appliedAt: text("applied_at"),
    appliedDateUnknown: bool("applied_date_unknown").notNull().default(false),
    appliedOutsideTool: bool("applied_outside_tool").notNull().default(false),
    submittedExportId: text("submitted_export_id"),
    submittedResumeVersionId: text("submitted_resume_version_id"),
    jdVersionId: text("jd_version_id"),
    analysisVersionId: text("analysis_version_id"),
    fitSnapshot: json<Record<string, unknown>>("fit_snapshot"),
    researchVersionId: text("research_version_id"),
    interviewPlanId: text("interview_plan_id"),
    recruiterContactId: text("recruiter_contact_id"),
    followUpDate: text("follow_up_date"),
    notes: text("notes"),
    archivedAt: text("archived_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("applications_job_idx").on(t.jobId), uniqueIndex("applications_submitted_export_uq").on(t.submittedExportId)],
);

export const applicationEvents = sqliteTable(
  "application_events",
  {
    id: id(),
    userId: userRef(),
    applicationId: text("application_id").references(() => applications.id, { onDelete: "cascade" }),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // status_change | note | applied | response | interview | offer | reopen | follow_up | outreach_sent | artifact
    fromStatus: text("from_status"),
    toStatus: text("to_status"),
    occurredAt: text("occurred_at").notNull(), // UTC
    timezone: text("timezone"),
    reason: text("reason"),
    payload: json<Record<string, unknown>>("payload").notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("app_events_app_idx").on(t.applicationId), index("app_events_job_idx").on(t.jobId)],
);

export const interviews = sqliteTable(
  "interviews",
  {
    id: id(),
    userId: userRef(),
    applicationId: text("application_id").references(() => applications.id, { onDelete: "cascade" }),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    roundName: text("round_name").notNull(),
    roundType: text("round_type"),
    scheduledAt: text("scheduled_at"), // UTC
    timezone: text("timezone"), // original IANA zone
    durationMinutes: integer("duration_minutes"),
    location: text("location"),
    status: text("status").notNull().default("scheduled"), // scheduled | completed | cancelled
    outcome: text("outcome"),
    calendarEventId: text("calendar_event_id"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("interviews_job_idx").on(t.jobId)],
);

export const contacts = sqliteTable(
  "contacts",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
    companyId: text("company_id").references(() => companies.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    role: text("role"),
    email: text("email"),
    linkedinUrl: text("linkedin_url"),
    origin: text("origin").notNull().default("user"), // user | sourced
    sourceUrl: text("source_url"),
    notes: text("notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("contacts_user_idx").on(t.userId)],
);

// ───────────────────────────── Tasks, runs, audit ─────────────────────────────

export const aiJobs = sqliteTable(
  "ai_jobs",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id"),
    runId: text("run_id"),
    workflow: text("workflow").notNull(),
    status: text("status").$type<TaskStatus>().notNull(),
    inputRefs: json<Record<string, unknown>>("input_refs").notNull().default({}),
    outputRefs: json<Record<string, unknown>>("output_refs").notNull().default({}),
    error: text("error"),
    attempts: integer("attempts").notNull().default(0),
    progress: text("progress"),
    provider: text("provider"),
    model: text("model"),
    promptVersion: text("prompt_version"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    costUsd: real("cost_usd"),
    idempotencyKey: text("idempotency_key"),
    startedAt: text("started_at"),
    finishedAt: text("finished_at"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_jobs_user_idx").on(t.userId, t.createdAt), uniqueIndex("ai_jobs_idem_uq").on(t.userId, t.idempotencyKey)],
);

export interface RunStep {
  key: "extract" | "match" | "resume" | "claim_review" | "recruiter_review" | "research" | "interview_prep" | "tracker";
  label: string;
  status: TaskStatus;
  error?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  outputRef?: Record<string, string> | null;
}

export const runs = sqliteTable(
  "runs",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id")
      .notNull()
      .references(() => jobs.id, { onDelete: "cascade" }),
    jdVersionId: text("jd_version_id").notNull(),
    status: text("status").$type<TaskStatus>().notNull(),
    steps: json<RunStep[]>("steps").notNull(),
    idempotencyKey: text("idempotency_key"),
    cancelRequested: bool("cancel_requested").notNull().default(false),
    nextAction: text("next_action"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("runs_job_idx").on(t.jobId), uniqueIndex("runs_idem_uq").on(t.userId, t.idempotencyKey)],
);

export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: id(),
    userId: userRef(),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    details: json<Record<string, unknown>>("details").notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("audit_user_idx").on(t.userId, t.createdAt)],
);

// ───────────────────────────── Discovery ─────────────────────────────

export const savedSearches = sqliteTable("saved_searches", {
  id: id(),
  userId: userRef(),
  name: text("name").notNull(),
  query: text("query").notNull(),
  filters: json<Record<string, unknown>>("filters").notNull().default({}),
  sourceKinds: json<string[]>("source_kinds").notNull().default([]), // adzuna | greenhouse | lever | ashby | web_search
  boardTokens: json<{ provider: string; token: string }[]>("board_tokens").notNull().default([]),
  cadence: text("cadence").notNull().default("manual"), // manual | daily | weekly
  schedulerEnabled: bool("scheduler_enabled").notNull().default(false),
  emailAlerts: bool("email_alerts").notNull().default(false),
  lastRunAt: text("last_run_at"),
  nextRunAt: text("next_run_at"),
  lastError: text("last_error"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const discoveredJobs = sqliteTable(
  "discovered_jobs",
  {
    id: id(),
    userId: userRef(),
    savedSearchId: text("saved_search_id").references(() => savedSearches.id, { onDelete: "set null" }),
    source: text("source").notNull(), // adzuna | greenhouse | lever | ashby | web_search | manual
    sourceUrl: text("source_url").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    title: text("title").notNull(),
    company: text("company"),
    location: text("location"),
    remoteType: text("remote_type"), // remote | hybrid | onsite | unknown
    seniority: text("seniority"),
    postedAt: text("posted_at"),
    discoveredAt: text("discovered_at").notNull(),
    lastCheckedAt: text("last_checked_at"),
    postingStatus: text("posting_status").notNull().default("unknown"), // active | expired | inaccessible | unknown | snippet_unverified
    salaryMin: real("salary_min"),
    salaryMax: real("salary_max"),
    currency: text("currency"),
    sponsorship: text("sponsorship").notNull().default("unknown"), // yes | no | unknown
    snippet: text("snippet"),
    description: text("description"),
    contentHash: text("content_hash"),
    isNew: bool("is_new").notNull().default(true),
    dismissed: bool("dismissed").notNull().default(false),
    savedJobId: text("saved_job_id"),
    isFixture: bool("is_fixture").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("discovered_canonical_uq").on(t.userId, t.canonicalUrl)],
);

export const scheduledRuns = sqliteTable("scheduled_runs", {
  id: id(),
  userId: userRef(),
  kind: text("kind").notNull(), // saved_search | email_sync
  refId: text("ref_id"),
  status: text("status").notNull(),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
  error: text("error"),
  result: json<Record<string, unknown>>("result").notNull().default({}),
});

// ───────────────────────────── Outreach & artifacts ─────────────────────────────

export const outreachDrafts = sqliteTable(
  "outreach_drafts",
  {
    id: id(),
    userId: userRef(),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    contactId: text("contact_id"),
    type: text("type").notNull(), // cover_letter | connection | referral | recruiter_email | follow_up | screening | strategy
    tone: text("tone"),
    recipient: json<{ name?: string | null; role?: string | null }>("recipient"),
    charLimit: integer("char_limit"),
    content: text("content").notNull(),
    variants: json<{ id: string; content: string; evidenceIds: string[] }[]>("variants").notNull().default([]),
    evidenceIds: json<string[]>("evidence_ids").notNull().default([]),
    missingInfo: json<string[]>("missing_info").notNull().default([]),
    version: integer("version").notNull().default(1),
    parentId: text("parent_id"),
    status: text("status").notNull().default("draft"), // draft | final | sent
    sentAt: text("sent_at"),
    sentChannel: text("sent_channel"),
    model: text("model"),
    promptVersion: text("prompt_version"),
    stale: bool("stale").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("outreach_job_idx").on(t.jobId)],
);

export interface ArtifactSection {
  key: string;
  title: string;
  content: string;
  sourceIds: string[];
  evidenceIds: string[];
  isHypothetical: boolean;
}

/** Generic generated artifact: product teardown, portfolio pieces, LinkedIn drafts, negotiation drafts, lessons. */
export const artifacts = sqliteTable(
  "artifacts",
  {
    id: id(),
    userId: userRef(),
    type: text("type").notNull(), // teardown | case_study | one_pager | portfolio_copy | presentation_outline | linkedin | negotiation | lesson
    jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
    projectIds: json<string[]>("project_ids").notNull().default([]),
    title: text("title").notNull(),
    subject: text("subject"), // e.g. product name
    sections: json<ArtifactSection[]>("sections").notNull().default([]),
    sensitiveTerms: json<string[]>("sensitive_terms").notNull().default([]),
    redactionApproved: bool("redaction_approved").notNull().default(false),
    inputVersion: json<Record<string, unknown>>("input_version").notNull().default({}),
    assumptions: json<string[]>("assumptions").notNull().default([]),
    unknowns: json<string[]>("unknowns").notNull().default([]),
    warnings: json<string[]>("warnings").notNull().default([]),
    version: integer("version").notNull().default(1),
    parentId: text("parent_id"),
    model: text("model"),
    promptVersion: text("prompt_version"),
    stale: bool("stale").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("artifacts_user_type_idx").on(t.userId, t.type)],
);

// ───────────────────────────── International ─────────────────────────────

export const countryResearch = sqliteTable(
  "country_research",
  {
    id: id(),
    userId: userRef(),
    country: text("country").notNull(),
    version: integer("version").notNull(),
    status: text("status").$type<TaskStatus>().notNull(),
    findings: json<Finding[]>("findings").notNull().default([]),
    sourceIds: json<string[]>("source_ids").notNull().default([]),
    unknowns: json<string[]>("unknowns").notNull().default([]),
    error: text("error"),
    model: text("model"),
    promptVersion: text("prompt_version"),
    createdAt: createdAt(),
  },
  (t) => [index("country_research_idx").on(t.userId, t.country)],
);

export interface NumericValue {
  value: number | null;
  unit?: string | null;
  currency?: string | null;
  date?: string | null;
  origin: "manual" | "sourced" | "estimate" | "unknown";
  sourceId?: string | null;
  note?: string | null;
}

export const comparisonScenarios = sqliteTable("comparison_scenarios", {
  id: id(),
  userId: userRef(),
  name: text("name").notNull(),
  countries: json<string[]>("countries").notNull().default([]),
  baseCurrency: text("base_currency").notNull().default("USD"),
  inputs: json<Record<string, Record<string, NumericValue>>>("inputs").notNull().default({}), // country -> field -> value
  priorities: json<string[]>("priorities").notNull().default([]),
  fx: json<Record<string, { rate: number; asOf: string; source: string; origin: "sourced" | "manual" }>>("fx").notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const fxRates = sqliteTable("fx_rates", {
  id: id(),
  base: text("base").notNull(),
  quote: text("quote").notNull(),
  rate: real("rate").notNull(),
  asOf: text("as_of").notNull(),
  source: text("source").notNull(),
  retrievedAt: text("retrieved_at").notNull(),
});

// ───────────────────────────── Mock interviews & feedback ─────────────────────────────

export const mockSessions = sqliteTable("mock_sessions", {
  id: id(),
  userId: userRef(),
  jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
  role: text("role").notNull(),
  round: text("round").notNull(),
  difficulty: text("difficulty").notNull().default("medium"),
  totalQuestions: integer("total_questions").notNull().default(5),
  companyFocus: bool("company_focus").notNull().default(false),
  status: text("status").notNull().default("active"), // active | paused | completed | abandoned
  currentIndex: integer("current_index").notNull().default(0),
  summary: json<Record<string, unknown>>("summary"),
  model: text("model"),
  promptVersion: text("prompt_version"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export interface RubricScore {
  dimension: "relevance" | "structure" | "reasoning" | "clarity" | "evidence" | "product_thinking";
  score: number; // 1..5
  reason: string;
  improvement: string;
}

export const mockTurns = sqliteTable(
  "mock_turns",
  {
    id: id(),
    userId: userRef(),
    sessionId: text("session_id")
      .notNull()
      .references(() => mockSessions.id, { onDelete: "cascade" }),
    idx: integer("idx").notNull(),
    question: text("question").notNull(),
    category: text("category"),
    answer: text("answer"),
    followupQuestion: text("followup_question"),
    followupAnswer: text("followup_answer"),
    rubric: json<RubricScore[]>("rubric").notNull().default([]),
    overallNote: text("overall_note"),
    evaluationStatus: text("evaluation_status").notNull().default("pending"), // pending | evaluated | failed
    attempt: integer("attempt").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("mock_turns_session_idx").on(t.sessionId)],
);

export const interviewFeedback = sqliteTable("interview_feedback", {
  id: id(),
  userId: userRef(),
  jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
  applicationId: text("application_id"),
  interviewId: text("interview_id"),
  round: text("round"),
  date: text("date"),
  questions: json<{ question: string; answer: string | null }[]>("questions").notNull().default([]),
  employerFeedback: text("employer_feedback"), // direct employer statements only
  userReflection: text("user_reflection"),
  outcome: text("outcome"), // passed | rejected | pending | unknown
  lessons: text("lessons"),
  suggestions: json<{ kind: string; text: string; status: string }[]>("suggestions").notNull().default([]),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ───────────────────────────── Learning ─────────────────────────────

export const learningResources = sqliteTable("learning_resources", {
  id: id(),
  userId: userRef(),
  skill: text("skill").notNull(),
  title: text("title").notNull(),
  url: text("url"),
  origin: text("origin").notNull(), // retrieved | user
  sourceId: text("source_id"),
  verifiedAt: text("verified_at"),
  notes: text("notes"),
  createdAt: createdAt(),
});

export const learningTasks = sqliteTable("learning_tasks", {
  id: id(),
  userId: userRef(),
  skill: text("skill").notNull(),
  title: text("title").notNull(),
  type: text("type").notNull(), // lesson | exercise | quiz | resource | goal | milestone
  content: json<Record<string, unknown>>("content").notNull().default({}),
  status: text("status").notNull().default("todo"), // todo | in_progress | done
  priorityScore: real("priority_score"),
  goal: text("goal"),
  targetDate: text("target_date"),
  completedAt: text("completed_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const analyticsFilters = sqliteTable("analytics_filters", {
  id: id(),
  userId: userRef(),
  name: text("name").notNull(),
  filters: json<Record<string, unknown>>("filters").notNull().default({}),
  createdAt: createdAt(),
});

// ───────────────────────────── Offers ─────────────────────────────

export const offers = sqliteTable("offers", {
  id: id(),
  userId: userRef(),
  jobId: text("job_id").references(() => jobs.id, { onDelete: "cascade" }),
  applicationId: text("application_id"),
  label: text("label").notNull(),
  baseSalary: real("base_salary"),
  currency: text("currency"),
  frequency: text("frequency").notNull().default("annual"), // annual | monthly | hourly
  hoursPerWeek: real("hours_per_week"),
  bonus: json<{ type: "fixed" | "percent" | "none"; value: number | null; guaranteed: boolean; note?: string | null }>("bonus"),
  equity: json<{ description?: string | null; estimatedAnnualValue: number | null; vesting?: string | null }>("equity"),
  benefits: text("benefits"),
  leaveDays: real("leave_days"),
  workModel: text("work_model"),
  probation: text("probation"),
  notice: text("notice"),
  relocation: text("relocation"),
  visa: text("visa"),
  deadline: text("deadline"),
  notes: text("notes"),
  netEstimate: json<NumericValue>("net_estimate"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const offerScenarios = sqliteTable("offer_scenarios", {
  id: id(),
  userId: userRef(),
  name: text("name").notNull(),
  offerIds: json<string[]>("offer_ids").notNull().default([]),
  baseCurrency: text("base_currency").notNull().default("USD"),
  factors: json<{ key: string; label: string; weight: number }[]>("factors").notNull().default([]),
  ratings: json<Record<string, Record<string, number | null>>>("ratings").notNull().default({}), // offerId -> factorKey -> rating
  fx: json<Record<string, { rate: number; asOf: string; source: string; origin: "sourced" | "manual" }>>("fx").notNull().default({}),
  assumptions: json<Record<string, unknown>>("assumptions").notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ───────────────────────────── Integrations ─────────────────────────────

export const syncSuggestions = sqliteTable(
  "sync_suggestions",
  {
    id: id(),
    userId: userRef(),
    provider: text("provider").notNull(), // gmail | calendar
    kind: text("kind").notNull(), // recruiter_message | interview_event | status_update
    externalId: text("external_id").notNull(),
    summary: text("summary").notNull(),
    payload: json<Record<string, unknown>>("payload").notNull().default({}),
    jobId: text("job_id"),
    status: text("status").notNull().default("pending"), // pending | accepted | dismissed
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sync_suggestion_ext_uq").on(t.userId, t.provider, t.externalId)],
);

// ───────────────────────────── Utilities ─────────────────────────────

export const documents = sqliteTable(
  "documents",
  {
    id: id(),
    userId: userRef(),
    filename: text("filename").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    category: text("category").notNull().default("other"), // resume | cover_letter | certificate | offer | evidence | portfolio | other
    filePath: text("file_path").notNull(),
    sha256: text("sha256").notNull(),
    jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
    evidenceId: text("evidence_id").references(() => evidence.id, { onDelete: "set null" }),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [index("documents_user_idx").on(t.userId)],
);

export const screeningAnswers = sqliteTable("screening_answers", {
  id: id(),
  userId: userRef(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  tags: json<string[]>("tags").notNull().default([]),
  evidenceIds: json<string[]>("evidence_ids").notNull().default([]),
  jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
  isTemplate: bool("is_template").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const chatThreads = sqliteTable("chat_threads", {
  id: id(),
  userId: userRef(),
  title: text("title").notNull(),
  jobId: text("job_id").references(() => jobs.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: id(),
    userId: userRef(),
    threadId: text("thread_id")
      .notNull()
      .references(() => chatThreads.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // user | assistant
    content: text("content").notNull(),
    citations: json<{ type: string; id: string; label: string }[]>("citations").notNull().default([]),
    proposedUpdates: json<{ id: string; type: string; payload: Record<string, unknown>; status: "pending" | "accepted" | "rejected" }[]>("proposed_updates").notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index("chat_messages_thread_idx").on(t.threadId)],
);

export const searchCache = sqliteTable(
  "search_cache",
  {
    id: id(),
    userId: userRef(),
    provider: text("provider").notNull(),
    queryHash: text("query_hash").notNull(),
    query: text("query").notNull(),
    results: json<unknown[]>("results").notNull().default([]),
    retrievedAt: text("retrieved_at").notNull(),
  },
  (t) => [index("search_cache_idx").on(t.userId, t.provider, t.queryHash)],
);
