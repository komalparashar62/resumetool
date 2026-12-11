"use client";
import { useApi } from "@/lib/client/api";
import type { DuplicateCandidate, FactRef } from "./shared";

export interface RequirementRow {
  id: string;
  jdVersionId: string;
  spanStart: number | null;
  spanEnd: number | null;
  quote: string | null;
  term: string;
  normalizedTerm: string;
  category: string;
  mandatoryState: string;
  priority: string;
  critical: boolean;
  isHardCondition: boolean;
  rationale: string | null;
  dedupKey: string;
  origin: string;
  userCorrected: boolean;
  excluded: boolean;
}
export interface MatchRowView {
  id: string;
  requirementId: string;
  state: string;
  evidenceIds: string[];
  rationale: string | null;
  gapType: string | null;
  userOverride: boolean;
  evidence: FactRef[];
}
export interface EligibilityView {
  requirementId: string | null;
  condition: string;
  type: string;
  state: string;
  nonNegotiable: boolean;
  evidenceIds: string[];
  explanation: string;
  userOverride?: boolean;
  originalState?: string;
  overrideNote?: string | null;
}
export interface AnalysisView {
  id: string;
  version: number;
  jdVersionId: string;
  fitScore: number | null;
  assessmentCoverage: number | null;
  keywordCoverage: { percent: number | null; matched: number; total: number; mandatory: { matched: number; total: number }; preferred: { matched: number; total: number }; terms: { term: string; mandatoryState: string; inResume: boolean }[]; resumeVersionId: string | null } | null;
  eligibility: EligibilityView[];
  recommendation: string | null;
  recommendationReason: string | null;
  strengths: string[];
  gaps: string[];
  unknowns: string[];
  preferenceFit: { factor: string; job: string | null; preference: string | null; state: string }[];
  redFlags: { text: string; quote: string | null; spanStart: number | null; spanEnd: number | null; kind: string; explanation: string }[];
  model: string | null;
  promptVersion: string | null;
  stale: boolean;
  createdAt: string;
  config: { scoring?: { thresholds: { strong: number; stretch: number; coverageWarning: number }; weights: Record<string, number>; criticalMultiplier: number }; kind?: string; isFixture?: boolean; fit?: { counts: Record<string, number>; lowConfidence: boolean; assessedWeight: number; totalWeight: number } };
  matches: MatchRowView[];
  facts: FactRef[];
}
export interface Workspace {
  job: {
    id: string;
    title: string;
    companyName: string | null;
    locationText: string | null;
    locations: string[];
    locationConfirmed: boolean;
    countryCode: string | null;
    workModel: string | null;
    seniority: string | null;
    language: string | null;
    source: string;
    sourceUrl: string | null;
    status: string;
    analysisStatus: string;
    resumeStatus: string;
    researchStatus: string;
    prepStatus: string;
    archivedAt: string | null;
    duplicateDecision: string | null;
    duplicateOfJobId: string | null;
    createdAt: string;
    updatedAt: string;
    metadata: {
      responsibilities?: string[];
      experienceRequired?: string | null;
      industry?: string | null;
      qualifications?: string[];
      compensation?: string | null;
      visaSponsorship?: string | null;
      deadline?: string | null;
      ambiguities?: string[];
      countryCodeSuggestion?: string | null;
      extractedAt?: string | null;
      extractionModel?: string | null;
    };
  };
  jdVersion: { id: string; version: number; rawText: string; sourceUrl: string | null; retrievedAt: string | null; createdAt: string } | null;
  jdVersions: { id: string; version: number; sourceUrl: string | null; retrievedAt: string | null; contentHash: string; createdAt: string }[];
  requirements: RequirementRow[];
  analysis: AnalysisView | null;
  analysisHistory: { id: string; version: number; jdVersion: number | null; createdAt: string; fitScore: number | null; assessmentCoverage: number | null; keywordCoverage: number | null; recommendation: string | null; model: string | null; promptVersion: string | null; kind: string | null; stale: boolean }[];
  duplicates: DuplicateCandidate[];
  approvedFacts: FactRef[];
  ai: { configured: boolean; isFixture: boolean; model: string | null };
}

export function useJobWorkspace(jobId: string) {
  // Poll while an analysis started elsewhere (e.g. the "Prepare application" run) is in progress.
  return useApi<Workspace>(`/api/jobs/${jobId}`, { refreshInterval: (d) => (d?.job.analysisStatus === "running" || d?.job.analysisStatus === "queued" ? 3000 : 0) });
}
