/**
 * Discovery source adapters. Each adapter talks to ONE permitted, documented API at a fixed host and
 * returns results normalised to NormalizedJob. No scraping of restricted platforms.
 *  - Adzuna job search API (requires app id + key)
 *  - Public employer job boards without keys: Greenhouse, Lever, Ashby (user adds company board tokens)
 * Web search is wired in the service layer (it needs the user's configured search provider).
 */
import { AppError } from "../errors";
import { normalizeAdzuna, normalizeAshby, normalizeGreenhouse, normalizeLever, isValidBoardToken } from "./normalize";
import { ADZUNA_COUNTRIES, type BoardProvider, type DiscoveryFilters, type NormalizedJob } from "./types";

export interface DiscoveryQuery {
  query: string;
  filters: DiscoveryFilters;
}

export interface DiscoveryAdapter {
  id: string;
  search(q: DiscoveryQuery): Promise<NormalizedJob[]>;
}

const UA = "CareerOS/1.0 (personal job-search assistant)";

async function getJson(url: string, label: string, timeoutMs = 20000): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": UA }, signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
  } catch (e) {
    throw new AppError("provider_unavailable", `Could not reach ${label} (${(e as Error).name === "TimeoutError" ? "timed out" : "network error"})`, 502, { provider: label });
  }
  if (res.status === 404) throw new AppError("board_not_found", `${label} returned 404 — check the board token / settings.`, 502, { provider: label });
  if (res.status === 401 || res.status === 403) throw new AppError("provider_auth_failed", `${label} rejected the request (HTTP ${res.status}). Check the credentials.`, 502, { provider: label });
  if (res.status === 429) throw new AppError("provider_rate_limited", `${label} rate limit reached; try again later.`, 502, { provider: label });
  if (!res.ok) throw new AppError("provider_error", `${label} returned HTTP ${res.status}.`, 502, { provider: label });
  try {
    return await res.json();
  } catch {
    throw new AppError("provider_error", `${label} returned an invalid response.`, 502, { provider: label });
  }
}

/** Build the Adzuna search URL (exported for tests). */
export function adzunaSearchUrl(creds: { appId: string; appKey: string }, q: DiscoveryQuery, page = 1, perPage = 50): string {
  const country = (q.filters.country ?? "").toLowerCase();
  const u = new URL(`https://api.adzuna.com/v1/api/jobs/${country}/search/${page}`);
  u.searchParams.set("app_id", creds.appId);
  u.searchParams.set("app_key", creds.appKey);
  u.searchParams.set("results_per_page", String(perPage));
  u.searchParams.set("content-type", "application/json");
  const what = [q.query, ...(q.filters.titles ?? [])].filter(Boolean).join(" ").trim();
  if (what) u.searchParams.set("what", what);
  if (q.filters.city) u.searchParams.set("where", q.filters.city);
  if (q.filters.postedWithinDays) u.searchParams.set("max_days_old", String(q.filters.postedWithinDays));
  if (q.filters.salaryMin && (!q.filters.salaryCurrency || q.filters.salaryCurrency.toUpperCase() === ADZUNA_COUNTRIES[country]?.currency)) u.searchParams.set("salary_min", String(q.filters.salaryMin));
  return u.toString();
}

export function adzunaAdapter(creds: { appId: string; appKey: string }): DiscoveryAdapter {
  return {
    id: "adzuna",
    async search(q) {
      const country = (q.filters.country ?? "").toLowerCase();
      if (!ADZUNA_COUNTRIES[country]) {
        throw new AppError("bad_request", `Adzuna needs a supported country filter (${Object.keys(ADZUNA_COUNTRIES).join(", ")}).`, 400, { provider: "adzuna" });
      }
      const data = await getJson(adzunaSearchUrl(creds, q), "Adzuna");
      return normalizeAdzuna(data, country);
    },
  };
}

export function boardUrl(provider: BoardProvider, token: string): string {
  const t = encodeURIComponent(token);
  if (provider === "greenhouse") return `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`;
  if (provider === "lever") return `https://api.lever.co/v0/postings/${t}?mode=json`;
  return `https://api.ashbyhq.com/posting-api/job-board/${t}?includeCompensation=true`;
}

const BOARD_LABEL: Record<BoardProvider, string> = { greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby" };

/** Fetch and normalise one public employer job board. */
export async function fetchBoard(provider: BoardProvider, token: string): Promise<NormalizedJob[]> {
  if (!isValidBoardToken(token)) throw new AppError("bad_request", `Invalid ${BOARD_LABEL[provider]} board token "${token}".`, 400);
  const data = await getJson(boardUrl(provider, token), `${BOARD_LABEL[provider]} board "${token}"`);
  if (provider === "greenhouse") return normalizeGreenhouse(data, token);
  if (provider === "lever") return normalizeLever(data, token);
  return normalizeAshby(data, token);
}

export function boardAdapter(provider: BoardProvider, token: string): DiscoveryAdapter {
  return { id: `${provider}:${token}`, search: () => fetchBoard(provider, token) };
}
