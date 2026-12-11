/**
 * Confidentiality redaction (FR-21). Case-insensitive, whole-word/phrase matching of user-defined sensitive terms.
 * Pure — used by the client preview and by the server when exporting (exports always apply redactions).
 */

export const REDACTED = "[REDACTED]";

/** Trim, drop blanks and case-insensitive duplicates. */
export function normalizeTerms(terms: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of terms) {
    const v = (t ?? "").replace(/\s+/g, " ").trim();
    if (v.length < 2) continue;
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termRegex(terms: string[]): RegExp | null {
  const list = normalizeTerms(terms).sort((a, b) => b.length - a.length);
  if (!list.length) return null;
  const alts = list.map((t) => escapeRe(t).replace(/ /g, "\\s+")).join("|");
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alts})(?![\\p{L}\\p{N}_])`, "giu");
}

export interface SensitiveMatch {
  start: number;
  end: number;
  text: string;
}

export function findSensitive(text: string, terms: string[]): SensitiveMatch[] {
  const re = termRegex(terms);
  if (!re || !text) return [];
  return [...text.matchAll(re)].map((m) => ({ start: m.index!, end: m.index! + m[0].length, text: m[0] }));
}

export function redact(text: string, terms: string[], replacement = REDACTED): string {
  const re = termRegex(terms);
  if (!re || !text) return text;
  return text.replace(re, replacement);
}

/** Segments for a highlighted preview: matched spans are flagged so the UI can show term → [REDACTED]. */
export function redactionSegments(text: string, terms: string[]): { text: string; sensitive: boolean }[] {
  const matches = findSensitive(text, terms);
  const out: { text: string; sensitive: boolean }[] = [];
  let pos = 0;
  for (const m of matches) {
    if (m.start > pos) out.push({ text: text.slice(pos, m.start), sensitive: false });
    out.push({ text: m.text, sensitive: true });
    pos = m.end;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), sensitive: false });
  return out;
}

export function countSensitive(texts: string[], terms: string[]): number {
  return texts.reduce((n, t) => n + findSensitive(t, terms).length, 0);
}
