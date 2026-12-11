/**
 * Pure country-comparison maths (FR-19). All numbers are computed in code from user inputs and dated
 * exchange rates; nothing is estimated by AI. Net income is only shown when the user supplied a manual
 * tax-rate assumption; otherwise it is "unknown". Missing exchange rates are never invented.
 */
import type { NumericValue } from "../db/schema";

export const TARGET_COUNTRIES = [
  { code: "IN", name: "India", currency: "INR" },
  { code: "US", name: "United States", currency: "USD" },
  { code: "UK", name: "United Kingdom", currency: "GBP" },
  { code: "CA", name: "Canada", currency: "CAD" },
  { code: "DE", name: "Germany", currency: "EUR" },
  { code: "AE", name: "United Arab Emirates", currency: "AED" },
  { code: "SG", name: "Singapore", currency: "SGD" },
  { code: "AU", name: "Australia", currency: "AUD" },
  { code: "NL", name: "Netherlands", currency: "EUR" },
] as const;

export const COUNTRY_TOPICS = [
  { key: "job_market", label: "Job market", query: "product manager job market" },
  { key: "visa", label: "Visa and work permit pathways", query: "skilled worker visa work permit official" },
  { key: "residency", label: "Residency", query: "permanent residency pathway official" },
  { key: "language", label: "Language", query: "workplace language requirements" },
  { key: "employment_conditions", label: "Employment conditions", query: "employment law notice period annual leave official" },
  { key: "cost_of_living", label: "Cost of living", query: "cost of living" },
  { key: "taxes", label: "Taxes", query: "income tax rates official" },
  { key: "healthcare", label: "Healthcare", query: "healthcare system residents official" },
  { key: "air_quality", label: "Air quality", query: "air quality index" },
  { key: "compensation", label: "Compensation", query: "product manager salary" },
] as const;

/** Country sections where unsupported claims must be reported as unknown. */
export const COUNTRY_SENSITIVE = new Set(["visa", "taxes", "compensation", "residency"]);

export function countryName(code: string): string {
  return TARGET_COUNTRIES.find((c) => c.code === code.toUpperCase())?.name ?? code;
}
export function defaultCurrency(code: string): string | null {
  return TARGET_COUNTRIES.find((c) => c.code === code.toUpperCase())?.currency ?? null;
}

export const FX_STALE_DAYS = 7;

export interface FxEntry {
  rate: number; // 1 unit of currency = rate units of base
  asOf: string;
  source: string;
  origin: "sourced" | "manual";
}

export function isFxStale(entry: Pick<FxEntry, "asOf" | "origin">, now: Date = new Date()): boolean {
  if (entry.origin !== "sourced") return false;
  const t = Date.parse(entry.asOf);
  if (isNaN(t)) return true;
  return now.getTime() - t > FX_STALE_DAYS * 86400_000;
}

/** Convert an amount to the base currency. Returns null when no rate is available (never guesses). */
export function convert(amount: number | null | undefined, currency: string | null | undefined, base: string, fx: Record<string, FxEntry | null | undefined>): number | null {
  if (amount == null || !isFinite(amount)) return null;
  if (!currency) return null;
  if (currency.toUpperCase() === base.toUpperCase()) return round(amount);
  const r = fx[currency.toUpperCase()];
  if (!r || !(r.rate > 0)) return null;
  return round(amount * r.rate);
}

export type Origin = NumericValue["origin"];

export interface ValueOut {
  native: number | null;
  currency: string | null;
  base: number | null;
  origin: Origin;
  note: string | null;
}

export interface ComparisonRow {
  country: string;
  label: string;
  currency: string | null;
  gross: ValueOut;
  taxRate: { value: number | null; origin: Origin; note: string | null };
  net: ValueOut;
  expenses: ValueOut;
  remainder: ValueOut;
  fx: (FxEntry & { currency: string; stale: boolean }) | null;
  warnings: string[];
}

export interface ComparisonInput {
  countries: string[];
  baseCurrency: string;
  inputs: Record<string, Record<string, NumericValue>>;
  fx: Record<string, FxEntry | null | undefined>;
  now?: Date;
}

export const FIELD_GROSS = "grossCompensation";
export const FIELD_EXPENSES = "householdExpenses";
export const FIELD_TAX = "taxRatePercent";

const round = (n: number) => Math.round(n * 100) / 100;

/** Side-by-side comparison rows. Every value carries its origin; net/remainder are unknown without a manual tax assumption. */
export function computeComparison(input: ComparisonInput): ComparisonRow[] {
  const base = input.baseCurrency.toUpperCase();
  const now = input.now ?? new Date();
  return input.countries.map((country) => {
    const fields = input.inputs[country] ?? {};
    const warnings: string[] = [];
    const grossIn = fields[FIELD_GROSS];
    const expIn = fields[FIELD_EXPENSES];
    const taxIn = fields[FIELD_TAX];
    const currency = (grossIn?.currency ?? expIn?.currency ?? defaultCurrency(country) ?? null)?.toUpperCase() ?? null;

    const mk = (v: NumericValue | undefined, fallbackCurrency: string | null): ValueOut => {
      const cur = (v?.currency ?? fallbackCurrency)?.toUpperCase() ?? null;
      const native = v?.value ?? null;
      return { native, currency: cur, base: convert(native, cur, base, input.fx), origin: native == null ? "unknown" : v!.origin, note: v?.note ?? null };
    };
    const gross = mk(grossIn, currency);
    const expenses = mk(expIn, currency);

    const taxValue = taxIn?.value ?? null;
    const taxManual = taxValue != null && taxIn?.origin === "manual" && taxValue >= 0 && taxValue <= 100;
    const taxRate = { value: taxManual ? taxValue : null, origin: (taxManual ? "manual" : "unknown") as Origin, note: taxManual ? "Your manual assumption — not tax advice" : "No manual tax assumption entered; exact tax cannot be determined" };

    let net: ValueOut = { native: null, currency: gross.currency, base: null, origin: "unknown", note: "Unknown — enter a manual tax-rate assumption to estimate net income" };
    if (taxManual && gross.native != null) {
      const n = round(gross.native * (1 - taxValue! / 100));
      net = { native: n, currency: gross.currency, base: convert(n, gross.currency, base, input.fx), origin: "estimate", note: `Estimate using your manual ${taxValue}% tax assumption` };
    }

    let remainder: ValueOut = { native: null, currency: gross.currency, base: null, origin: "unknown", note: net.native == null ? "Unknown until net income can be estimated" : "Unknown — expenses not entered" };
    if (net.native != null && expenses.native != null) {
      const sameCur = net.currency && net.currency === expenses.currency;
      const nativeRem = sameCur ? round(net.native - expenses.native) : null;
      const baseRem = net.base != null && expenses.base != null ? round(net.base - expenses.base) : null;
      remainder = { native: nativeRem, currency: sameCur ? net.currency : null, base: baseRem, origin: "estimate", note: "Estimated net minus your expenses" };
    }

    let fxOut: ComparisonRow["fx"] = null;
    const currencies = [...new Set([gross.currency, expenses.currency].filter((c): c is string => !!c && c !== base))];
    for (const c of currencies) {
      const r = input.fx[c];
      if (!r) warnings.push(`No exchange rate for ${c} → ${base}. Enter a manual rate to convert.`);
      else {
        const stale = isFxStale(r, now);
        if (stale) warnings.push(`Exchange rate ${c} → ${base} is from ${r.asOf.slice(0, 10)} (older than ${FX_STALE_DAYS} days).`);
        if (!fxOut) fxOut = { ...r, currency: c, stale };
      }
    }
    if (gross.native == null) warnings.push("Gross compensation not entered.");
    return { country, label: countryName(country), currency, gross, taxRate, net, expenses, remainder, fx: fxOut, warnings };
  });
}
