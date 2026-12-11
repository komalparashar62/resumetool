/** Shared discovery types (pure; usable from client and server). */

export const SOURCE_KINDS = ["adzuna", "greenhouse", "lever", "ashby", "web_search"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];
export type DiscoverySource = SourceKind | "manual";

export const BOARD_PROVIDERS = ["greenhouse", "lever", "ashby"] as const;
export type BoardProvider = (typeof BOARD_PROVIDERS)[number];

export type PostingStatus = "active" | "expired" | "inaccessible" | "unknown" | "snippet_unverified";
export type RemoteType = "remote" | "hybrid" | "onsite" | "unknown";
export type Sponsorship = "yes" | "no" | "unknown";
export type SponsorshipFilter = "any" | "yes" | "no" | "unknown" | "yes_or_unknown";

export const SENIORITY_LEVELS = ["intern", "junior", "mid", "senior", "lead", "principal", "director", "executive"] as const;
export type Seniority = (typeof SENIORITY_LEVELS)[number];

/** Country codes supported by the Adzuna API, with the currency Adzuna reports salaries in. */
export const ADZUNA_COUNTRIES: Record<string, { name: string; currency: string }> = {
  gb: { name: "United Kingdom", currency: "GBP" },
  us: { name: "United States", currency: "USD" },
  ca: { name: "Canada", currency: "CAD" },
  de: { name: "Germany", currency: "EUR" },
  au: { name: "Australia", currency: "AUD" },
  nl: { name: "Netherlands", currency: "EUR" },
  sg: { name: "Singapore", currency: "SGD" },
  in: { name: "India", currency: "INR" },
  fr: { name: "France", currency: "EUR" },
  at: { name: "Austria", currency: "EUR" },
  be: { name: "Belgium", currency: "EUR" },
  br: { name: "Brazil", currency: "BRL" },
  ch: { name: "Switzerland", currency: "CHF" },
  es: { name: "Spain", currency: "EUR" },
  it: { name: "Italy", currency: "EUR" },
  mx: { name: "Mexico", currency: "MXN" },
  nz: { name: "New Zealand", currency: "NZD" },
  pl: { name: "Poland", currency: "PLN" },
  za: { name: "South Africa", currency: "ZAR" },
};

export interface DiscoveryFilters {
  titles?: string[];
  domain?: string | null;
  country?: string | null; // ISO-3166 alpha-2, lowercase (e.g. "gb")
  city?: string | null;
  workModels?: ("remote" | "hybrid" | "onsite")[];
  seniority?: Seniority[];
  postedWithinDays?: number | null;
  salaryMin?: number | null;
  salaryCurrency?: string | null;
  sponsorship?: SponsorshipFilter;
}

/** A discovery result normalised from any adapter, before persistence. */
export interface NormalizedJob {
  source: DiscoverySource;
  sourceUrl: string;
  title: string;
  company: string | null;
  location: string | null;
  remoteType: RemoteType;
  seniority: Seniority | null;
  postedAt: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  currency: string | null;
  sponsorship: Sponsorship;
  snippet: string | null;
  description: string | null;
  postingStatus: PostingStatus;
  department?: string | null;
  isFixture?: boolean;
}

export interface BoardToken {
  provider: BoardProvider;
  token: string;
}

export const POSTING_STATUS_LABEL: Record<PostingStatus, string> = {
  active: "Active — listed by the employer / verified reachable",
  expired: "Expired",
  inaccessible: "Inaccessible — sign-in or blocked",
  unknown: "Not verified",
  snippet_unverified: "Search result — not a confirmed vacancy",
};
