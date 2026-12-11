/**
 * Pure, deterministic checks for outreach drafts (FR-18). No DB access — safe for unit tests and the client.
 * AI output is untrusted: these checks strip contact details that were not in the inputs, flag the character
 * limit, verify the real company/role are present and keep salary / work-authorisation statements blank.
 */

export const OUTREACH_TYPES = ["cover_letter", "connection", "referral", "recruiter_email", "follow_up", "screening", "strategy"] as const;
export type OutreachType = (typeof OUTREACH_TYPES)[number];

export const OUTREACH_TYPE_LABEL: Record<OutreachType, string> = {
  cover_letter: "Cover letter",
  connection: "Connection message",
  referral: "Referral request",
  recruiter_email: "Recruiter email",
  follow_up: "Follow-up",
  screening: "Screening question answers",
  strategy: "Application strategy",
};

/** Sensible default limits (LinkedIn connection notes are 300 characters). The user can change them. */
export const DEFAULT_CHAR_LIMIT: Partial<Record<OutreachType, number>> = { connection: 300 };

export const OUTREACH_TONES = ["professional", "warm", "concise", "enthusiastic", "formal"] as const;

export const SENT_CHANNELS = ["email", "linkedin", "company_site", "referral", "phone", "in_person", "other"] as const;

export type ContactKind = "email" | "phone" | "url";
export interface ContactDetail {
  kind: ContactKind;
  value: string;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>()"'\]]+/gi;
const BARE_DOMAIN_RE = /\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|io|ai|net|org|co|dev|app|me|in|uk|de|us|ca|au|sg|ae|nl)(?:\/[^\s<>()"'\]]*)?(?![a-z0-9-])/gi;
const PHONE_RE = /(?<![\w+])\+?\(?\d[\d\s().-]{7,}\d(?![\w])/g;

function trimTrailingPunct(s: string): string {
  return s.replace(/[.,;:!?)]+$/, "");
}
const digits = (s: string) => s.replace(/\D/g, "");

/** Find email addresses, phone numbers and URLs/domains in text. */
export function findContactDetails(text: string): ContactDetail[] {
  const out: ContactDetail[] = [];
  const emails = new Set<string>();
  for (const m of text.matchAll(EMAIL_RE)) {
    emails.add(m[0].toLowerCase());
    out.push({ kind: "email", value: m[0] });
  }
  const withoutEmails = text.replace(EMAIL_RE, " ");
  const urls: string[] = [];
  for (const m of withoutEmails.matchAll(URL_RE)) urls.push(trimTrailingPunct(m[0]));
  const withoutUrls = withoutEmails.replace(URL_RE, " ");
  for (const m of withoutUrls.matchAll(BARE_DOMAIN_RE)) urls.push(trimTrailingPunct(m[0]));
  for (const u of urls) if (u) out.push({ kind: "url", value: u });
  for (const m of withoutUrls.matchAll(PHONE_RE)) {
    const v = m[0].trim();
    const d = digits(v);
    if (d.length < 9 || d.length > 15) continue;
    if (/^\d{4}\s*[-–]\s*\d{4}$/.test(v)) continue; // year ranges
    out.push({ kind: "phone", value: v });
  }
  return out;
}

function presentIn(detail: ContactDetail, inputs: string, inputDetails: ContactDetail[]): boolean {
  const lower = inputs.toLowerCase();
  if (detail.kind === "phone") {
    const d = digits(detail.value);
    return inputDetails.some((x) => x.kind === "phone" && digits(x.value) === d);
  }
  const v = detail.value.toLowerCase();
  if (lower.includes(v)) return true;
  if (detail.kind === "url") {
    const bare = v.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
    return bare.length > 0 && lower.includes(bare);
  }
  return false;
}

/**
 * Remove email addresses, phone numbers and URLs that do not appear in `inputs` (everything the model was given).
 * The whole sentence containing an unseen detail is dropped so no dangling "reach me at" text remains.
 * Returns cleaned text and what was removed so the UI can warn.
 */
export function stripUnseenContactDetails(text: string, inputs: string): { text: string; removed: ContactDetail[] } {
  const inputDetails = findContactDetails(inputs);
  const removed: ContactDetail[] = [];
  const parts = splitSentences(text).filter((s) => {
    if (/^\n+$/.test(s)) return true;
    const unseen = findContactDetails(s).filter((d) => !presentIn(d, inputs, inputDetails));
    if (!unseen.length) return true;
    removed.push(...unseen);
    return false;
  });
  if (!removed.length) return { text, removed };
  return { text: rejoin(parts).replace(/\n{3,}/g, "\n\n").trim(), removed };
}

export interface CharLimitResult {
  length: number;
  limit: number | null;
  withinLimit: boolean;
  overBy: number;
}

export function checkCharLimit(text: string, limit: number | null | undefined): CharLimitResult {
  const length = [...text].length;
  if (!limit || limit <= 0) return { length, limit: null, withinLimit: true, overBy: 0 };
  return { length, limit, withinLimit: length <= limit, overBy: Math.max(0, length - limit) };
}

/** Shorten to the limit at a sentence (or word) boundary. Only used when the user explicitly asks to trim. */
export function trimToLimit(text: string, limit: number): string {
  const chars = [...text];
  if (chars.length <= limit) return text;
  const cut = chars.slice(0, limit).join("");
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), cut.endsWith(".") ? cut.length - 1 : -1);
  if (sentenceEnd >= limit * 0.5) return cut.slice(0, sentenceEnd + 1).trim();
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut).trim();
}

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Main part of a job title ("Senior PM, Payments (Remote)" → "Senior PM"). */
export function roleCore(title: string): string {
  return title.split(/\s[-–—|]\s|,|\(/)[0].trim();
}

/** Check that the draft names the actual company and role. */
export function mentionsCompanyAndRole(text: string, company: string | null | undefined, title: string | null | undefined): { company: boolean; role: boolean } {
  const t = norm(text);
  const c = company ? norm(company) : "";
  const r = title ? norm(title) : "";
  const core = title ? norm(roleCore(title)) : "";
  return { company: !c || t.includes(c), role: !r || t.includes(r) || (!!core && t.includes(core)) };
}

const PLACEHOLDER_RE = /\[add [^\]\n]{1,80}\]/gi;

/** Explicit blanks the user must fill, e.g. "[add salary expectation]". */
export function findPlaceholders(text: string): string[] {
  const seen = new Map<string, string>();
  for (const m of text.matchAll(PLACEHOLDER_RE)) if (!seen.has(m[0].toLowerCase())) seen.set(m[0].toLowerCase(), m[0]);
  return [...seen.values()];
}

export const PLACEHOLDERS = {
  salary: "[add salary expectation]",
  workAuthorisation: "[add work authorisation status]",
  noticePeriod: "[add notice period]",
} as const;

const SALARY_RE =
  /\b(salary|compensation|pay|ctc|package|remuneration|rate)\b[^.!?\n]{0,60}?([$€£₹¥]\s?\d|\b\d[\d,.]*\s?(k|lpa|lakh|lakhs|crore|usd|eur|gbp|inr|sgd|aed|cad|aud)\b)|[$€£₹]\s?\d[\d,.]*\s?(k|m)?\s*(\/|per)\s*(year|yr|annum|hour|hr|month)/i;
const WORK_AUTH_RE =
  /\b(authori[sz]ed to work|work authori[sz]ation|right to work|eligible to work|(do not|don't|won't|will not|never) (need|require)\b[^.!?\n]{0,25}sponsorship|(need|require)s? (visa |work )?sponsorship|visa (status|holder)|(i am|i'm|as) an? [\w-]+ citizen|citizenship|permanent resident|green card|work permit|h-?1b)\b/i;
const NOTICE_RE = /\b(notice period|available to start|can start (immediately|in \d+|within)|serving (my )?notice)\b/i;

/** Split into sentences without breaking decimals ("2.5x"). Newlines are preserved as separate tokens. */
export function splitSentences(text: string): string[] {
  return text.split(/(\n+)/).flatMap((chunk) => (/^\n+$/.test(chunk) ? [chunk] : chunk.split(/(?<=[.!?])\s+(?=["'(\[A-Z0-9])/)));
}

function rejoin(parts: string[]): string {
  let out = "";
  for (const p of parts) {
    if (/^\n+$/.test(p)) out = out.replace(/[ \t]+$/, "") + p;
    else if (!p) continue;
    else out += out && !out.endsWith("\n") ? " " + p : p;
  }
  return out;
}

/**
 * Keep salary, work-authorisation and notice-period statements blank unless they come from the user's own text:
 * any such sentence (without an existing placeholder) is replaced by an explicit placeholder and listed as missing.
 */
export function guardUnsupportedFacts(text: string, userText = ""): { text: string; missing: string[]; replaced: string[] } {
  const user = norm(userText);
  const missing = new Set<string>();
  const replaced: string[] = [];
  const parts = splitSentences(text).map((s) => {
    if (/^\n+$/.test(s) || /\[add /i.test(s)) return s;
    const checks: [RegExp, string][] = [
      [SALARY_RE, PLACEHOLDERS.salary],
      [WORK_AUTH_RE, PLACEHOLDERS.workAuthorisation],
      [NOTICE_RE, PLACEHOLDERS.noticePeriod],
    ];
    for (const [re, ph] of checks) {
      const m = re.exec(s);
      if (m && !(user && user.includes(norm(s.trim())))) {
        missing.add(ph);
        replaced.push(s.trim());
        return ph;
      }
    }
    return s;
  });
  return { text: rejoin(parts), missing: [...missing], replaced };
}

export interface DraftCheck {
  id: string;
  ok: boolean;
  label: string;
  detail?: string;
}

/** Deterministic checks shown next to every draft. */
export function checkDraft(content: string, opts: { company?: string | null; title?: string | null; charLimit?: number | null }): { checks: DraftCheck[]; charLimit: CharLimitResult; placeholders: string[]; contactDetails: ContactDetail[] } {
  const limit = checkCharLimit(content, opts.charLimit);
  const mention = mentionsCompanyAndRole(content, opts.company, opts.title);
  const placeholders = findPlaceholders(content);
  const contactDetails = findContactDetails(content);
  const checks: DraftCheck[] = [
    {
      id: "char_limit",
      ok: limit.withinLimit,
      label: limit.limit ? `Length ${limit.length}/${limit.limit} characters` : `Length ${limit.length} characters (no limit set)`,
      detail: limit.withinLimit ? undefined : `Over the limit by ${limit.overBy} characters`,
    },
  ];
  if (opts.company) checks.push({ id: "company", ok: mention.company, label: mention.company ? `Names the company (${opts.company})` : `Does not name the company (${opts.company})` });
  if (opts.title) checks.push({ id: "role", ok: mention.role, label: mention.role ? `Names the role (${opts.title})` : `Does not name the role (${opts.title})` });
  checks.push({ id: "placeholders", ok: placeholders.length === 0, label: placeholders.length ? `${placeholders.length} placeholder(s) to fill before sending` : "No placeholders left" });
  if (contactDetails.length) checks.push({ id: "contact_details", ok: false, label: `Contains contact details or links (${contactDetails.map((d) => d.value).join(", ")}) — confirm they are correct` });
  return { checks, charLimit: limit, placeholders, contactDetails };
}
