/** Pure classification of a posting check ("Check posting"). */
import type { PostingStatus } from "./types";

const CLOSED_MARKERS = [
  /no longer accepting applications/,
  /(this|the) (job|position|role|posting|vacancy) (is )?(no longer|not) (available|open|active)/,
  /(job|position|role|posting|vacancy) has (been )?(filled|closed|expired)/,
  /(this|the) (job|posting|vacancy) has expired/,
  /applications? (are |is )?(now )?closed/,
  /posting (is )?closed/,
  /job not found/,
  /the page you are looking for (doesn't|does not) exist/,
];

export interface PostingCheckInput {
  httpStatus?: number | null;
  text?: string | null;
  finalUrl?: string | null;
  loginWall?: boolean;
  /** schema.org JobPosting validThrough, if present. */
  validThrough?: string | null;
  /** Whether the page carried JobPosting structured data. */
  hasJobPosting?: boolean;
  /** The result came from a web search snippet; reachable pages must look like a posting to count as active. */
  fromSearchSnippet?: boolean;
  error?: string | null;
  now?: Date;
}

export interface PostingCheckResult {
  status: PostingStatus;
  reason: string;
}

/**
 * Classify a posting from a fetch result:
 * active (2xx, no closed markers) · expired (404/410, closed markers, past validThrough, error redirect)
 * · inaccessible (401/403, login wall) · unknown (network errors, 429/5xx, or a reachable page that is not clearly a posting).
 */
export function classifyPostingStatus(i: PostingCheckInput): PostingCheckResult {
  if (i.error) return { status: "unknown", reason: `Could not check: ${i.error}` };
  const s = i.httpStatus ?? 0;
  if (s === 404 || s === 410) return { status: "expired", reason: `The page returned HTTP ${s} (removed or expired).` };
  if (s === 401 || s === 403) return { status: "inaccessible", reason: `The page requires sign-in or blocks automated access (HTTP ${s}). Open it in your browser.` };
  if (s === 429 || s >= 500 || s === 0) return { status: "unknown", reason: s ? `The site returned HTTP ${s}; try again later.` : "No response." };
  if (s >= 400) return { status: "unknown", reason: `The page returned HTTP ${s}.` };
  if (i.finalUrl && /[?&]error=true\b/.test(i.finalUrl)) return { status: "expired", reason: "The job board redirected to its error page (posting removed)." };
  if (i.loginWall) return { status: "inaccessible", reason: "The page shows a sign-in wall. Open it in your browser and paste the description if needed." };
  const text = (i.text ?? "").toLowerCase().replace(/\s+/g, " ");
  const marker = CLOSED_MARKERS.find((r) => r.test(text));
  if (marker) return { status: "expired", reason: "The page says the posting is closed or no longer available." };
  if (i.validThrough) {
    const vt = Date.parse(i.validThrough);
    if (!isNaN(vt) && vt < (i.now ?? new Date()).getTime()) return { status: "expired", reason: `The posting's structured data says it was valid until ${i.validThrough.slice(0, 10)}.` };
  }
  if (i.fromSearchSnippet && !i.hasJobPosting) return { status: "unknown", reason: "The page is reachable, but CareerOS could not confirm it is a job posting. Open it to check." };
  return { status: "active", reason: `The page is reachable (HTTP ${s}) and shows no closed-posting markers.` };
}
