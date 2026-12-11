/** Before/after diff of resume entries: added, removed and reworded claims (FR-09, FR-17). Pure. */
import type { ResumeContent } from "../db/schema";
import type { ResumeDiff } from "./types";
import { allEntries } from "./text";

export function normText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9%$€£₹.]+/g, " ")
    .replace(/\.(?=\s|$)/g, "")
    .replace(/(^|\s)\.+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenSet(s: string): Set<string> {
  return new Set(normText(s).split(" ").filter((t) => t.length > 1 || /\d/.test(t)));
}

/** Jaccard similarity of word sets (0..1). */
export function jaccard(a: string, b: string): number {
  const A = tokenSet(a);
  const B = tokenSet(b);
  if (!A.size && !B.size) return 1;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

const REWORD_THRESHOLD = 0.4;

export function diffResumes(prev: ResumeContent | null, next: ResumeContent, baseVersionId: string | null = null): ResumeDiff {
  const diff: ResumeDiff = { baseVersionId, added: [], removed: [], reworded: [], unchanged: 0 };
  const before = prev ? allEntries(prev).filter((x) => x.entry.text.trim()) : [];
  const after = allEntries(next).filter((x) => x.entry.text.trim());
  const usedBefore = new Set<number>();
  const pending: typeof after = [];
  // 1. Same entry id (manual revisions keep ids).
  for (const a of after) {
    const idx = before.findIndex((b, i) => !usedBefore.has(i) && b.entry.id === a.entry.id);
    if (idx < 0) {
      pending.push(a);
      continue;
    }
    usedBefore.add(idx);
    const b = before[idx];
    if (normText(b.entry.text) === normText(a.entry.text)) diff.unchanged++;
    else diff.reworded.push({ entryId: a.entry.id, section: a.section.type, before: b.entry.text, after: a.entry.text });
  }
  // 2. Identical text anywhere in the same section type (regenerated ids).
  const pending2: typeof after = [];
  for (const a of pending) {
    const idx = before.findIndex((b, i) => !usedBefore.has(i) && b.section.type === a.section.type && normText(b.entry.text) === normText(a.entry.text));
    if (idx >= 0) {
      usedBefore.add(idx);
      diff.unchanged++;
    } else pending2.push(a);
  }
  // 3. Most similar remaining entry in the same section type → reworded; otherwise added.
  for (const a of pending2) {
    let best = -1;
    let bestScore = 0;
    before.forEach((b, i) => {
      if (usedBefore.has(i) || b.section.type !== a.section.type) return;
      const s = jaccard(a.entry.text, b.entry.text);
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    });
    if (best >= 0 && bestScore >= REWORD_THRESHOLD) {
      usedBefore.add(best);
      diff.reworded.push({ entryId: a.entry.id, section: a.section.type, before: before[best].entry.text, after: a.entry.text });
    } else diff.added.push({ entryId: a.entry.id, section: a.section.type, text: a.entry.text });
  }
  before.forEach((b, i) => {
    if (!usedBefore.has(i)) diff.removed.push({ entryId: b.entry.id, section: b.section.type, text: b.entry.text });
  });
  return diff;
}
