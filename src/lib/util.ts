import crypto from "node:crypto";

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();
export const sha256 = (s: string | Buffer) => crypto.createHash("sha256").update(s).digest("hex");

export function normalizeWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(inc|ltd|llc|limited|gmbh|pvt|private|plc|corp|corporation|co|bv|ag|sa|pte)\b\.?/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Canonicalise a URL for duplicate detection: lowercase host, strip tracking params, hash and trailing slash. */
export function canonicalizeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    const drop = [/^utm_/i, /^gh_src$/i, /^ref$/i, /^source$/i, /^src$/i, /^trk/i, /^fbclid$/i, /^gclid$/i, /^lever-/i, /^mc_/i];
    for (const key of [...u.searchParams.keys()]) if (drop.some((r) => r.test(key))) u.searchParams.delete(key);
    u.searchParams.sort();
    let s = `${u.protocol}//${u.hostname}${u.port ? ":" + u.port : ""}${u.pathname.replace(/\/+$/, "")}`;
    const q = u.searchParams.toString();
    if (q) s += "?" + q;
    return s;
  } catch {
    return null;
  }
}

/** Content hash for duplicate detection — insensitive to whitespace and case. */
export function contentHash(text: string): string {
  return sha256(normalizeWhitespace(text.toLowerCase()));
}

export function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}

export function slugify(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}

export function uniq<T>(arr: T[]): T[] {
  return [...new Set(arr)];
}
