export interface Round {
  id: string;
  name: string;
  type: string;
  reported: boolean;
  date?: string | null;
}

export interface Question {
  id: string;
  planId: string | null;
  category: string;
  question: string;
  intent: string | null;
  evidenceIds: string[];
  storyIds: string[];
  answerOutline: string | null;
  followups: string[];
  rubric: string[];
  gaps: string[];
  isHypothetical: boolean;
  userAnswer: string | null;
  status: string;
  source: string;
}

export interface Task {
  id: string;
  taskKey: string | null;
  title: string;
  description: string | null;
  category: string | null;
  dayIndex: number | null;
  dueDate: string | null;
  completedAt: string | null;
  origin: string;
  isInferred: boolean;
}

export interface PlanExtras {
  introduction?: string | null;
  motivationRole?: string | null;
  motivationCompany?: string | null;
  jobChangeGuidance?: string | null;
  questionsForRecruiter?: string[];
  questionsForHiringManager?: string[];
  compensationPrep?: string | null;
  extrasEvidenceIds?: string[];
  unknowns?: string[];
  researchAvailable?: boolean;
  researchUnavailableNote?: string | null;
  feedbackUsed?: number;
  feedbackLessons?: string[];
  error?: string | null;
  questionBasis?: Record<string, { basis: string; findingIds: string[]; round?: string | null }>;
  schedule?: { days: number; dateKnown: boolean; compressed: boolean; startDate: string | null; notes: string[] };
  revision?: { fromVersion: number | null; preservedAnswers: number; preservedCompletedTasks: number };
}

export interface PlanViewData {
  job: { id: string; title: string; companyName: string | null; prepStatus: string; researchStatus: string };
  versions: { id: string; version: number; createdAt: string; status: string }[];
  aiConfigured: boolean;
  researchAvailable: boolean;
  newerResearch: boolean;
  plan: null | {
    id: string;
    version: number;
    status: string;
    stale: boolean;
    interviewDate: string | null;
    hoursPerDay: number | null;
    rounds: Round[];
    extras: PlanExtras;
    model: string | null;
    createdAt: string;
    updatedAt: string;
    isFixture: boolean;
  };
  questions: Question[];
  tasks: Task[];
  evidence: Record<string, { id: string; claim: string; status: string }>;
  stories: Record<string, { id: string; title: string; status: string; result: string | null }>;
  findings: Record<string, { claim: string; section: string; type: string }>;
  revisionSummary: null | {
    focusGaps: string[];
    questionsNeedingEvidence: number;
    questionsWithoutAnswer: number;
    storyIdsToReview: string[];
    tasksCompleted: number;
    tasksTotal: number;
    completionPercent: number | null;
    overdueTasks: string[];
  };
}
