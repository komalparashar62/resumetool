/**
 * Job intake, JD analysis, matching, scoring, eligibility and red flags (FR-05..FR-08, FR-29 red flags).
 * Other work packages and the orchestrator import from here.
 */
export { createJob, addJdVersion, resolveDuplicate, findJobDuplicates, fetchJobPage, currentJdVersion } from "./intake";
export type { Job, JdVersion, Requirement, AnalysisVersion, Match, CreateJobInput } from "./intake";
export { extractJob, listRequirementsForVersion, markAnalysesStale, ExtractSchema, REQUIREMENT_CATEGORIES, MANDATORY_STATES, PRIORITIES, EXTRACT_PROMPT_VERSION } from "./extract";
export { analyseJob, rescoreJob, latestAnalysis, MatchSchema, MATCH_PROMPT_VERSION, RESCORE_PROMPT_VERSION } from "./analyse";
export type { EligibilityRow } from "./analyse";
export {
  getJobWorkspace,
  listJobs,
  updateJob,
  deleteJob,
  confirmLocation,
  addRequirement,
  updateRequirement,
  overrideMatch,
  overrideEligibility,
  listJdVersions,
  describeFacts,
  listApprovedFacts,
  getLatestAnalysisWithMatches,
} from "./manage";
export type { FactRef, JobListItem, JobPatch, RequirementInput, RequirementPatch } from "./manage";
export type { DuplicateCandidate, DuplicateReason, JobMetaExt, PreferenceFitRow, MatchOverride, EligibilityOverride } from "./pure";
export type { JobMetadata } from "../../db/schema";
