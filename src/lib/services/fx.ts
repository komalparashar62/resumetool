import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { newId, nowIso } from "../util";

export interface FxRate {
  base: string;
  quote: string;
  rate: number;
  asOf: string; // date the rate applies to (from the source)
  source: string;
  retrievedAt: string;
  stale: boolean; // older than 7 days
}

const STALE_DAYS = 7;
const SOURCE = "Frankfurter (European Central Bank reference rates)";

function isStale(asOf: string) {
  return Date.now() - Date.parse(asOf) > STALE_DAYS * 86400_000;
}

/** Latest cached rate (any age). */
export function cachedRate(base: string, quote: string): FxRate | null {
  const r = getDb()
    .select()
    .from(schema.fxRates)
    .where(and(eq(schema.fxRates.base, base.toUpperCase()), eq(schema.fxRates.quote, quote.toUpperCase())))
    .orderBy(desc(schema.fxRates.retrievedAt))
    .get();
  return r ? { base: r.base, quote: r.quote, rate: r.rate, asOf: r.asOf, source: r.source, retrievedAt: r.retrievedAt, stale: isStale(r.asOf) } : null;
}

/**
 * Get a dated exchange rate from a public reference source (ECB via Frankfurter), cached for 12h.
 * Returns null when the currency is not covered or the source is unreachable — callers must then ask
 * for a manual rate and label it as manual. Rates are never invented.
 */
export async function getFxRate(base: string, quote: string, opts: { refresh?: boolean } = {}): Promise<FxRate | null> {
  const b = base.toUpperCase();
  const q = quote.toUpperCase();
  if (b === q) return { base: b, quote: q, rate: 1, asOf: nowIso().slice(0, 10), source: "identity", retrievedAt: nowIso(), stale: false };
  const cached = cachedRate(b, q);
  if (cached && !opts.refresh && Date.now() - Date.parse(cached.retrievedAt) < 12 * 3600_000) return cached;
  if (process.env.CAREEROS_FIXTURE_AI === "1" && process.env.NODE_ENV === "test") return cached; // no network in unit tests
  try {
    const res = await fetch(`https://api.frankfurter.app/latest?from=${encodeURIComponent(b)}&to=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return cached;
    const data = (await res.json()) as { date?: string; rates?: Record<string, number> };
    const rate = data.rates?.[q];
    if (!rate || !data.date) return cached;
    const row = { id: newId(), base: b, quote: q, rate, asOf: data.date, source: SOURCE, retrievedAt: nowIso() };
    getDb().insert(schema.fxRates).values(row).run();
    return { ...row, stale: isStale(row.asOf) };
  } catch {
    return cached;
  }
}
