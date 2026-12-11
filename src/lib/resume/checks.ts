/**
 * ATS extraction checks (FR-11). Compares independently extracted file text with the canonical resume.
 * Pure: renderers/extractors live in the service; this module only judges the results.
 */
import type { LocaleRuleSet, ResumeContent } from "../db/schema";
import type { FormatValidation, ValidationCheck } from "./types";
import { canonicalLines } from "./text";

/** Normalise for comparison: unify dashes/quotes/bullets, lowercase, collapse whitespace. */
export function normalizeForCompare(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‐-―−]/g, "-")
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[•▪◦·]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function words(s: string): string[] {
  return normalizeForCompare(s)
    .replace(/[|]/g, " ")
    .split(" ")
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
}

/** Multiset recall of canonical words in the extracted text, 0..1 (1 = every canonical word survived). */
export function textSimilarity(canonical: string, extracted: string): number {
  const c = words(canonical);
  if (!c.length) return 1;
  const bag = new Map<string, number>();
  for (const w of words(extracted)) bag.set(w, (bag.get(w) ?? 0) + 1);
  let hit = 0;
  for (const w of c) {
    const n = bag.get(w) ?? 0;
    if (n > 0) {
      hit++;
      bag.set(w, n - 1);
    }
  }
  const recall = hit / c.length;
  // Penalise large amounts of extra text (e.g. duplicated content) mildly.
  const extra = [...bag.values()].reduce((s, n) => s + n, 0);
  const precision = c.length / (c.length + extra);
  return Math.round(Math.min(recall, 0.5 + precision / 2) * 1000) / 1000;
}

/** Characters that the extractor lost or replaced (\u0000, U+FFFD) or that are missing compared with canonical. */
export function missingCharacters(canonical: string, extracted: string): string[] {
  const ex = new Set([...normalizeForCompare(extracted)]);
  const missing = new Set<string>();
  for (const ch of new Set([...normalizeForCompare(canonical)])) {
    if (/\s/.test(ch)) continue;
    if (!ex.has(ch)) missing.add(ch);
  }
  return [...missing];
}

export function hasReplacementChars(s: string): boolean {
  return /[\u0000�]/.test(s);
}

function digits(s: string) {
  return s.replace(/\D/g, "");
}

export interface ExtractionInput {
  format: "pdf" | "docx" | "txt";
  content: ResumeContent;
  extracted: string;
  pageCount: number | null;
  rules: LocaleRuleSet;
  /** Characters the embedded font cannot draw (PDF only; computed by the renderer). */
  unsupportedGlyphs?: string[];
  /** Unbreakable tokens wider than the text column (PDF only). */
  overflowTokens?: string[];
}

export function runExtractionChecks(input: ExtractionInput): FormatValidation {
  const { content, extracted, format, rules } = input;
  // Compare against the canonical line text (format-specific bullet glyphs are not content).
  const canonical = canonicalLines(content)
    .map((l) => l.text)
    .join("\n");
  const exNorm = normalizeForCompare(extracted);
  const checks: ValidationCheck[] = [];
  const add = (key: string, label: string, status: ValidationCheck["status"], critical: boolean, detail: string) => checks.push({ key, label, status, critical, detail });

  // 1. Text extractable
  const name = content.contact.name?.trim();
  if (!exNorm) add("text_extractable", "Text extractable", "fail", true, "No selectable text could be extracted from the file.");
  else if (name && !exNorm.includes(normalizeForCompare(name))) add("text_extractable", "Text extractable", "fail", true, "Text was extracted but the candidate name is not present.");
  else add("text_extractable", "Text extractable", "pass", true, `${extracted.length} characters extracted.`);

  // 2. Section order
  const headings = canonicalLines(content)
    .filter((l) => l.kind === "heading")
    .map((l) => l.text);
  let pos = 0;
  const missingHeadings: string[] = [];
  let outOfOrder = false;
  for (const h of headings) {
    const n = normalizeForCompare(h);
    const idx = exNorm.indexOf(n, pos);
    if (idx < 0) {
      if (exNorm.includes(n)) outOfOrder = true;
      else missingHeadings.push(h);
      continue;
    }
    pos = idx + n.length;
  }
  if (missingHeadings.length) add("section_order", "Section order", "fail", true, `Missing section heading(s): ${missingHeadings.join(", ")}.`);
  else if (outOfOrder) add("section_order", "Section order", "fail", true, "Sections appear in a different order than the canonical resume.");
  else add("section_order", "Section order", "pass", true, headings.length ? `Order matches: ${headings.join(" → ")}.` : "No sections.");

  // 3. Missing / replaced characters
  const glyphs = input.unsupportedGlyphs ?? [];
  const replaced = hasReplacementChars(extracted);
  const missing = missingCharacters(canonical, extracted);
  if (glyphs.length || replaced || missing.length) {
    const parts: string[] = [];
    if (glyphs.length) parts.push(`font cannot render: ${glyphs.map((c) => JSON.stringify(c)).join(" ")}`);
    if (replaced) parts.push("extracted text contains replacement characters");
    if (missing.length) parts.push(`characters missing after extraction: ${missing.slice(0, 12).map((c) => JSON.stringify(c)).join(" ")}`);
    add("missing_characters", "Missing or replaced characters", "fail", true, parts.join("; ") + ".");
  } else add("missing_characters", "Missing or replaced characters", "pass", true, "All characters survived rendering and extraction.");

  // 4. Contact integrity
  const contactProblems: string[] = [];
  const email = content.contact.email?.trim();
  const phone = content.contact.phone?.trim();
  if (email && !exNorm.replace(/\s/g, "").includes(email.toLowerCase())) contactProblems.push(`email "${email}" not found intact`);
  if (phone && !digits(extracted).includes(digits(phone))) contactProblems.push(`phone "${phone}" not found intact`);
  if (!email && !phone) add("contact_integrity", "Contact details", "warn", true, "No email or phone on the resume. Add them in Career profile.");
  else if (contactProblems.length) add("contact_integrity", "Contact details", "fail", true, contactProblems.join("; ") + ".");
  else add("contact_integrity", "Contact details", "pass", true, "Email/phone present in the body text and intact.");

  // 5. Date integrity
  const dates = content.sections.flatMap((s) => s.items.map((i) => i.dates).filter((d): d is string => !!d && !!d.trim()));
  const badDates = dates.filter((d) => !exNorm.includes(normalizeForCompare(d)));
  const formatsSeen = new Set(dates.map((d) => d.replace(/\d/g, "9").replace(/[A-Za-z]{3}/g, "Mmm")));
  if (badDates.length) add("date_integrity", "Dates", "fail", true, `Date(s) not found intact: ${badDates.slice(0, 5).join(", ")}.`);
  else if (formatsSeen.size > 3) add("date_integrity", "Dates", "warn", false, "Dates use inconsistent formats.");
  else add("date_integrity", "Dates", "pass", true, dates.length ? `${dates.length} date range(s) intact (${rules.dateFormat}).` : "No dates.");

  // 6. Page count vs locale preference (PDF is the reference rendering)
  if (input.pageCount != null) {
    const { min, max } = rules.lengthPages;
    if (input.pageCount > max + 1) add("page_count", "Page count", "fail", false, `${input.pageCount} pages; the locale profile prefers ${min}–${max}. Shorten the resume.`);
    else if (input.pageCount > max) add("page_count", "Page count", "warn", false, `${input.pageCount} pages; the locale profile prefers ${min}–${max}.`);
    else add("page_count", "Page count", "pass", false, `${input.pageCount} page(s); preference ${min}–${max} (${rules.pageSize}).`);
  }

  // 7. Overflow / truncation
  const overflow = input.overflowTokens ?? [];
  const longEntries = content.sections.flatMap((s) => s.items.flatMap((i) => i.entries)).filter((e) => e.text.length > 400);
  if (overflow.length) add("overflow", "Overflow / truncation", "fail", true, `Unbreakable text wider than the page column would be split or clipped: ${overflow.slice(0, 3).map((t) => `"${t.slice(0, 40)}${t.length > 40 ? "…" : ""}"`).join(", ")}.`);
  else if (longEntries.length) add("overflow", "Overflow / truncation", "warn", false, `${longEntries.length} entr${longEntries.length === 1 ? "y is" : "ies are"} longer than 400 characters; consider splitting.`);
  else add("overflow", "Overflow / truncation", "pass", true, "No overflowing or truncated text detected.");

  // 8. Normalised text similarity
  const sim = textSimilarity(canonical, extracted);
  const pct = Math.round(sim * 1000) / 10;
  if (sim < 0.9) add("text_similarity", "Text matches canonical resume", "fail", true, `${pct}% of canonical words recovered from the file.`);
  else if (sim < 0.98) add("text_similarity", "Text matches canonical resume", "warn", false, `${pct}% of canonical words recovered from the file.`);
  else add("text_similarity", "Text matches canonical resume", "pass", true, `${pct}% of canonical words recovered from the file.`);

  return { format, pageCount: input.pageCount, extractedChars: extracted.length, checks };
}

export function criticalFailures(v: FormatValidation): ValidationCheck[] {
  return v.checks.filter((c) => c.critical && c.status === "fail");
}
