export interface DiscoveredJob {
  id: string;
  savedSearchId: string | null;
  source: string;
  sourceUrl: string;
  canonicalUrl: string;
  title: string;
  company: string | null;
  location: string | null;
  remoteType: string | null;
  seniority: string | null;
  postedAt: string | null;
  discoveredAt: string;
  lastCheckedAt: string | null;
  postingStatus: string;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  sponsorship: string;
  snippet: string | null;
  description: string | null;
  isNew: boolean;
  dismissed: boolean;
  savedJobId: string | null;
  isFixture: boolean;
  newInThisRun?: boolean;
}

export interface Filters {
  titles?: string[];
  domain?: string | null;
  country?: string | null;
  city?: string | null;
  workModels?: ("remote" | "hybrid" | "onsite")[];
  seniority?: string[];
  postedWithinDays?: number | null;
  salaryMin?: number | null;
  salaryCurrency?: string | null;
  sponsorship?: "any" | "yes" | "no" | "unknown" | "yes_or_unknown";
}

export interface BoardToken {
  provider: "greenhouse" | "lever" | "ashby";
  token: string;
}

export interface SearchSpec {
  query: string;
  sources: string[];
  boardTokens: BoardToken[];
  filters: Filters;
}

export interface SourceError {
  source: string;
  code: string;
  message: string;
}
