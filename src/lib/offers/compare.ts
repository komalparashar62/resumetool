/**
 * Offer comparison (FR-27). Pure, deterministic functions: annual cash normalisation, currency
 * conversion with dated or manual rates, and weighted scoring. No DB/network; exchange rates are
 * passed in (from getFxRate or entered manually) and are never invented here.
 */

export type PayFrequency = "annual" | "monthly" | "hourly";

export interface OfferTerms {
  id: string;
  label: string;
  baseSalary: number | null;
  currency: string | null;
  frequency: PayFrequency | string;
  hoursPerWeek: number | null;
  bonus: { type: "fixed" | "percent" | "none"; value: number | null; guaranteed: boolean; note?: string | null } | null;
  equity: { description?: string | null; estimatedAnnualValue: number | null; vesting?: string | null } | null;
  netEstimate?: { value: number | null; currency?: string | null; origin: string; note?: string | null } | null;
}

export interface FxEntry {
  rate: number; // 1 unit of the offer currency = `rate` units of the base currency
  asOf: string;
  source: string;
  origin: "sourced" | "manual";
  stale?: boolean;
}

export interface Amount {
  value: number | null;
  /** Why the value is unknown (null when known). */
  unknownReason: string | null;
}

const known = (value: number): Amount => ({ value, unknownReason: null });
const unknown = (reason: string): Amount => ({ value: null, unknownReason: reason });

export const WEEKS_PER_YEAR = 52;
export const MONTHS_PER_YEAR = 12;

/** Annualised base salary in the offer's own currency: annual as-is, monthly × 12, hourly × hours/week × 52. */
export function annualBase(o: Pick<OfferTerms, "baseSalary" | "frequency" | "hoursPerWeek">): Amount {
  if (o.baseSalary === null || o.baseSalary === undefined || !Number.isFinite(o.baseSalary)) return unknown("Base salary not recorded");
  if (o.baseSalary < 0) return unknown("Base salary is negative");
  switch (o.frequency) {
    case "annual":
      return known(o.baseSalary);
    case "monthly":
      return known(o.baseSalary * MONTHS_PER_YEAR);
    case "hourly":
      if (!o.hoursPerWeek || o.hoursPerWeek <= 0) return unknown("Hours per week needed to annualise an hourly rate");
      return known(o.baseSalary * o.hoursPerWeek * WEEKS_PER_YEAR);
    default:
      return unknown(`Unknown pay frequency "${o.frequency}"`);
  }
}

/** Annual bonus amount in the offer's currency (percent bonuses are a share of annual base). */
export function annualBonus(o: Pick<OfferTerms, "bonus" | "baseSalary" | "frequency" | "hoursPerWeek">): Amount {
  const b = o.bonus;
  if (!b || b.type === "none") return known(0);
  if (b.value === null || b.value === undefined || !Number.isFinite(b.value)) return unknown("Bonus amount not recorded");
  if (b.type === "fixed") return known(b.value);
  const base = annualBase(o);
  if (base.value === null) return unknown(`Percent bonus needs annual base (${base.unknownReason})`);
  return known((base.value * b.value) / 100);
}

export interface CashBreakdown {
  currency: string | null;
  annualBase: Amount;
  guaranteedCash: Amount; // base + guaranteed bonus
  variableTarget: Amount; // non-guaranteed bonus at target
  variableExpected: Amount; // target × payout assumption (when given)
  equityAnnual: Amount; // user's estimate, labelled as an estimate
  totalAtTarget: Amount; // guaranteed + variable at stated target + equity estimate (payout not assured)
  totalKnown: Amount; // guaranteed + expected variable + equity, only when all three are known
}

/**
 * Separate guaranteed cash, variable estimates and equity, in the offer's own currency.
 * `variablePayoutPercent` is the user's assumption for expected payout of non-guaranteed variable pay (100 = target).
 */
export function cashBreakdown(o: OfferTerms, opts: { variablePayoutPercent?: number | null } = {}): CashBreakdown {
  const base = annualBase(o);
  const bonus = annualBonus(o);
  const guaranteedBonus = o.bonus?.guaranteed ? bonus : known(0);
  const variableTarget = o.bonus && o.bonus.type !== "none" && !o.bonus.guaranteed ? bonus : known(0);
  const guaranteedCash = base.value !== null && guaranteedBonus.value !== null ? known(base.value + guaranteedBonus.value) : unknown(base.unknownReason ?? guaranteedBonus.unknownReason ?? "Unknown");
  let variableExpected: Amount;
  if (variableTarget.value === null) variableExpected = variableTarget;
  else if (variableTarget.value === 0) variableExpected = known(0);
  else if (opts.variablePayoutPercent === null || opts.variablePayoutPercent === undefined) variableExpected = unknown("No payout assumption entered for variable pay");
  else variableExpected = known((variableTarget.value * opts.variablePayoutPercent) / 100);
  const equityAnnual = !o.equity ? known(0) : o.equity.estimatedAnnualValue === null || o.equity.estimatedAnnualValue === undefined ? unknown("Equity value not estimated") : known(o.equity.estimatedAnnualValue);
  const sum = (parts: Amount[]) => {
    const missing = parts.find((p) => p.value === null);
    return missing ? unknown(`Total unavailable: ${missing.unknownReason}`) : known(parts.reduce((s, p) => s + (p.value as number), 0));
  };
  return {
    currency: o.currency ? o.currency.toUpperCase() : null,
    annualBase: base,
    guaranteedCash,
    variableTarget,
    variableExpected,
    equityAnnual,
    totalAtTarget: sum([guaranteedCash, variableTarget, equityAnnual]),
    totalKnown: sum([guaranteedCash, variableExpected, equityAnnual]),
  };
}

/** Convert an amount with a rate entry. Unknown amount or missing rate → unknown. */
export function convert(amount: Amount, fx: FxEntry | null, fromCurrency: string | null, baseCurrency: string): Amount {
  if (amount.value === null) return amount;
  if (!fromCurrency) return unknown("Offer currency not recorded");
  if (fromCurrency.toUpperCase() === baseCurrency.toUpperCase()) return amount;
  if (!fx || !(fx.rate > 0)) return unknown(`No ${fromCurrency.toUpperCase()}→${baseCurrency.toUpperCase()} rate; enter a manual rate`);
  return known(amount.value * fx.rate);
}

export interface ConvertedOffer {
  offerId: string;
  label: string;
  currency: string | null;
  native: CashBreakdown;
  base: Omit<CashBreakdown, "currency"> & { currency: string };
  fx: (FxEntry & { pair: string }) | null;
  needsManualRate: boolean;
  netEstimate: OfferTerms["netEstimate"];
}

/** Normalise one offer and convert it to the base currency using the supplied rate (keyed by offer currency). */
export function convertOffer(o: OfferTerms, baseCurrency: string, rates: Record<string, FxEntry | null | undefined>, opts: { variablePayoutPercent?: number | null } = {}): ConvertedOffer {
  const native = cashBreakdown(o, opts);
  const cur = native.currency;
  const baseCur = baseCurrency.toUpperCase();
  const same = !!cur && cur === baseCur;
  const fx = same ? null : cur ? (rates[cur] ?? null) : null;
  const c = (a: Amount) => convert(a, same ? { rate: 1, asOf: "", source: "identity", origin: "sourced" } : fx, cur, baseCur);
  return {
    offerId: o.id,
    label: o.label,
    currency: cur,
    native,
    base: {
      currency: baseCur,
      annualBase: c(native.annualBase),
      guaranteedCash: c(native.guaranteedCash),
      variableTarget: c(native.variableTarget),
      variableExpected: c(native.variableExpected),
      equityAnnual: c(native.equityAnnual),
      totalAtTarget: c(native.totalAtTarget),
      totalKnown: c(native.totalKnown),
    },
    fx: fx && cur ? { ...fx, pair: `${cur}/${baseCur}` } : null,
    needsManualRate: !!cur && !same && !fx,
    netEstimate: o.netEstimate ?? null,
  };
}

export interface Factor {
  key: string;
  label: string;
  weight: number;
}

export interface WeightedScore {
  /** Σ(weight × rating) / Σ(weights of factors with a known rating); null when no known weighted factor. */
  score: number | null;
  knownWeight: number;
  totalWeight: number;
  knownFactors: string[];
  missingFactors: string[];
  coverage: number | null; // knownWeight / totalWeight
  display: string;
}

export const RATING_MIN = 1;
export const RATING_MAX = 5;

export function isKnownRating(r: unknown): r is number {
  return typeof r === "number" && Number.isFinite(r) && r >= RATING_MIN && r <= RATING_MAX;
}

/** Weighted score for one offer. Factors with weight ≤ 0 are ignored; unknown ratings are excluded from both sums. */
export function weightedScore(factors: Factor[], ratings: Record<string, number | null | undefined>): WeightedScore {
  const weighted = factors.filter((f) => Number.isFinite(f.weight) && f.weight > 0);
  const knownF = weighted.filter((f) => isKnownRating(ratings[f.key]));
  const knownWeight = knownF.reduce((s, f) => s + f.weight, 0);
  const totalWeight = weighted.reduce((s, f) => s + f.weight, 0);
  const score = knownWeight > 0 ? knownF.reduce((s, f) => s + f.weight * (ratings[f.key] as number), 0) / knownWeight : null;
  const coverage = totalWeight > 0 ? knownWeight / totalWeight : null;
  const missing = weighted.filter((f) => !isKnownRating(ratings[f.key])).map((f) => f.label);
  return {
    score,
    knownWeight,
    totalWeight,
    knownFactors: knownF.map((f) => f.label),
    missingFactors: missing,
    coverage,
    display: score === null ? "No score — no weighted factor has a known rating" : `${score.toFixed(2)} / ${RATING_MAX} (rated ${knownF.length} of ${weighted.length} weighted factors, ${Math.round((coverage ?? 0) * 100)}% of weight)`,
  };
}

export const DEFAULT_FACTORS: Factor[] = [
  { key: "guaranteed_cash", label: "Guaranteed cash", weight: 3 },
  { key: "variable_equity", label: "Variable pay & equity", weight: 1 },
  { key: "role_scope", label: "Role scope & growth", weight: 3 },
  { key: "team_manager", label: "Team & manager", weight: 2 },
  { key: "work_model", label: "Work model & location", weight: 2 },
  { key: "benefits_leave", label: "Benefits & leave", weight: 1 },
  { key: "stability_visa", label: "Stability, visa & relocation", weight: 1 },
];

export interface ComparisonInput {
  offers: OfferTerms[];
  baseCurrency: string;
  factors: Factor[];
  ratings: Record<string, Record<string, number | null>>; // offerId → factorKey → rating
  rates: Record<string, FxEntry | null | undefined>; // currency → rate into base
  variablePayoutPercent?: Record<string, number | null>; // offerId → payout assumption
}

export interface ComparisonRow {
  offer: ConvertedOffer;
  score: WeightedScore;
}

export interface Comparison {
  baseCurrency: string;
  rows: ComparisonRow[];
  missingRates: string[];
  ranking: { offerId: string; label: string; score: number }[]; // only offers with a score
  unknowns: string[];
}

/** Side-by-side comparison of ≥2 offers. Offers without a usable rate keep native values and report the gap. */
export function compareOffers(input: ComparisonInput): Comparison {
  const base = input.baseCurrency.toUpperCase();
  const rows = input.offers.map((o) => ({
    offer: convertOffer(o, base, input.rates, { variablePayoutPercent: input.variablePayoutPercent?.[o.id] ?? null }),
    score: weightedScore(input.factors, input.ratings[o.id] ?? {}),
  }));
  const missingRates = [...new Set(rows.filter((r) => r.offer.needsManualRate).map((r) => r.offer.currency!))];
  const unknowns: string[] = [];
  for (const r of rows) {
    if (!r.offer.currency) unknowns.push(`${r.offer.label}: currency not recorded`);
    if (r.offer.native.annualBase.unknownReason) unknowns.push(`${r.offer.label}: ${r.offer.native.annualBase.unknownReason}`);
    if (r.offer.native.equityAnnual.unknownReason) unknowns.push(`${r.offer.label}: ${r.offer.native.equityAnnual.unknownReason}`);
    if (r.offer.native.variableExpected.unknownReason) unknowns.push(`${r.offer.label}: ${r.offer.native.variableExpected.unknownReason}`);
    if (r.score.missingFactors.length) unknowns.push(`${r.offer.label}: unrated factors — ${r.score.missingFactors.join(", ")}`);
  }
  for (const c of missingRates) unknowns.push(`No exchange rate for ${c}→${base}; enter a manual rate (labelled manual).`);
  const ranking = rows
    .filter((r) => r.score.score !== null)
    .map((r) => ({ offerId: r.offer.offerId, label: r.offer.label, score: r.score.score as number }))
    .sort((a, b) => b.score - a.score);
  return { baseCurrency: base, rows, missingRates, ranking, unknowns };
}

/** Validate a manual exchange rate entry; returns an error message or null. */
export function manualRateError(rate: unknown, asOf: unknown): string | null {
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0) return "Manual rate must be a positive number";
  if (typeof asOf !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return "Manual rate needs the date it applies to (YYYY-MM-DD)";
  return null;
}
