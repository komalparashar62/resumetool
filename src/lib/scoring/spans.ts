/** Locating requirement quotes in the original JD and building non-overlapping highlight segments (FR-06). */

/**
 * Find the exact [start, end) offsets of `quote` in `text`, tolerant of whitespace and case differences.
 * Returns null if the quote is not present (AI quotes are never trusted without verification).
 */
export function locateQuote(text: string, quote: string | null | undefined, fromIndex = 0): { start: number; end: number } | null {
  if (!quote) return null;
  const q = quote.trim();
  if (!q) return null;
  const direct = text.indexOf(q, fromIndex);
  if (direct >= 0) return { start: direct, end: direct + q.length };
  // Build a map from normalised-text positions back to original offsets.
  const normChars: string[] = [];
  const map: number[] = [];
  let prevSpace = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      if (!prevSpace) {
        normChars.push(" ");
        map.push(i);
      }
      prevSpace = true;
    } else {
      normChars.push(ch.toLowerCase());
      map.push(i);
      prevSpace = false;
    }
  }
  const norm = normChars.join("");
  const nq = q.replace(/\s+/g, " ").toLowerCase();
  const startNorm = norm.indexOf(nq, map.findIndex((m) => m >= fromIndex) >>> 0);
  if (startNorm < 0) return null;
  const start = map[startNorm];
  const end = map[startNorm + nq.length - 1] + 1;
  return { start, end };
}

export interface Span {
  start: number;
  end: number;
  ids: string[];
  priorityKey: number; // higher wins the visual state for overlapping parts
  state: string;
}

export interface Segment {
  text: string;
  start: number;
  end: number;
  spans: { ids: string[]; state: string } | null;
}

/**
 * Deterministically split text into non-overlapping segments. Overlapping spans are merged: the segment
 * keeps all requirement ids and takes the state of the highest-priority span. Original text is preserved exactly.
 */
export function buildSegments(text: string, spans: Span[]): Segment[] {
  const valid = spans.filter((s) => s.start >= 0 && s.end <= text.length && s.end > s.start);
  const cuts = new Set<number>([0, text.length]);
  for (const s of valid) {
    cuts.add(s.start);
    cuts.add(s.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const segs: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const covering = valid.filter((s) => s.start <= a && s.end >= b);
    if (!covering.length) segs.push({ text: text.slice(a, b), start: a, end: b, spans: null });
    else {
      const top = [...covering].sort((x, y) => y.priorityKey - x.priorityKey || x.start - y.start)[0];
      segs.push({ text: text.slice(a, b), start: a, end: b, spans: { ids: [...new Set(covering.flatMap((c) => c.ids))].sort(), state: top.state } });
    }
  }
  // Merge adjacent segments with identical span sets for cleaner markup.
  const out: Segment[] = [];
  for (const s of segs) {
    const last = out[out.length - 1];
    if (last && JSON.stringify(last.spans) === JSON.stringify(s.spans)) {
      last.text += s.text;
      last.end = s.end;
    } else out.push({ ...s });
  }
  return out;
}
