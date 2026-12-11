import { describe, it, expect } from "vitest";
import { annualBase, annualBonus, cashBreakdown, compareOffers, convert, manualRateError, weightedScore, type OfferTerms } from "@/lib/offers/compare";

const offer = (over: Partial<OfferTerms> = {}): OfferTerms => ({ id: "o1", label: "Offer A", baseSalary: 100000, currency: "EUR", frequency: "annual", hoursPerWeek: null, bonus: null, equity: null, ...over });

describe("annual cash normalisation", () => {
  it("annualises annual, monthly and hourly pay", () => {
    expect(annualBase(offer()).value).toBe(100000);
    expect(annualBase(offer({ baseSalary: 5000, frequency: "monthly" })).value).toBe(60000);
    expect(annualBase(offer({ baseSalary: 50, frequency: "hourly", hoursPerWeek: 40 })).value).toBe(104000);
  });
  it("reports unknowns instead of guessing", () => {
    expect(annualBase(offer({ baseSalary: 50, frequency: "hourly", hoursPerWeek: null }))).toEqual({ value: null, unknownReason: expect.stringMatching(/Hours per week/) });
    expect(annualBase(offer({ baseSalary: null })).value).toBeNull();
  });
  it("separates guaranteed cash, variable pay and equity", () => {
    expect(annualBonus(offer({ bonus: { type: "percent", value: 10, guaranteed: false } })).value).toBe(10000);
    const b = cashBreakdown(offer({ bonus: { type: "percent", value: 10, guaranteed: false }, equity: { estimatedAnnualValue: 5000 } }), { variablePayoutPercent: 50 });
    expect(b.guaranteedCash.value).toBe(100000);
    expect(b.variableTarget.value).toBe(10000);
    expect(b.variableExpected.value).toBe(5000);
    expect(b.equityAnnual.value).toBe(5000);
    expect(b.totalAtTarget.value).toBe(115000);
    expect(b.totalKnown.value).toBe(110000);
    const g = cashBreakdown(offer({ bonus: { type: "fixed", value: 8000, guaranteed: true } }));
    expect(g.guaranteedCash.value).toBe(108000);
    expect(g.variableTarget.value).toBe(0);
    const noAssumption = cashBreakdown(offer({ bonus: { type: "fixed", value: 8000, guaranteed: false } }));
    expect(noAssumption.variableExpected.value).toBeNull();
    expect(noAssumption.totalKnown.value).toBeNull();
    expect(cashBreakdown(offer({ equity: { estimatedAnnualValue: null } })).equityAnnual.unknownReason).toMatch(/not estimated/);
  });
});

describe("currency conversion", () => {
  it("converts with a supplied rate and never invents one", () => {
    expect(convert({ value: 100, unknownReason: null }, { rate: 1.1, asOf: "2026-01-01", source: "x", origin: "manual" }, "EUR", "USD").value).toBeCloseTo(110);
    expect(convert({ value: 100, unknownReason: null }, null, "EUR", "USD").value).toBeNull();
    expect(convert({ value: 100, unknownReason: null }, null, "USD", "USD").value).toBe(100);
  });
  it("flags offers needing a manual rate in a comparison", () => {
    const c = compareOffers({
      offers: [offer(), offer({ id: "o2", label: "Offer B", currency: "INR", baseSalary: 3000000 })],
      baseCurrency: "EUR",
      factors: [],
      ratings: {},
      rates: {},
    });
    expect(c.missingRates).toEqual(["INR"]);
    expect(c.rows[1].offer.needsManualRate).toBe(true);
    expect(c.rows[1].offer.base.annualBase.value).toBeNull();
    expect(c.rows[1].offer.native.annualBase.value).toBe(3000000);
    expect(c.unknowns.join(" ")).toMatch(/manual rate/);
  });
  it("validates manual rates", () => {
    expect(manualRateError(0, "2026-01-01")).toMatch(/positive/);
    expect(manualRateError(0.011, "")).toMatch(/date/);
    expect(manualRateError(0.011, "2026-01-01")).toBeNull();
  });
});

describe("weighted score", () => {
  const factors = [
    { key: "pay", label: "Pay", weight: 3 },
    { key: "growth", label: "Growth", weight: 2 },
    { key: "commute", label: "Commute", weight: 1 },
    { key: "ignored", label: "Ignored", weight: 0 },
  ];
  it("excludes unknown ratings from both sums and reports coverage", () => {
    const s = weightedScore(factors, { pay: 4, growth: null, commute: 2, ignored: 5 });
    expect(s.score).toBeCloseTo((3 * 4 + 1 * 2) / 4);
    expect(s.knownWeight).toBe(4);
    expect(s.totalWeight).toBe(6);
    expect(s.coverage).toBeCloseTo(4 / 6);
    expect(s.missingFactors).toEqual(["Growth"]);
  });
  it("gives no score when no weighted factor has a known rating", () => {
    const s = weightedScore(factors, { growth: null, ignored: 5 });
    expect(s.score).toBeNull();
    expect(s.display).toMatch(/No score/);
    expect(weightedScore([], {}).score).toBeNull();
  });
  it("ignores out-of-range ratings", () => {
    expect(weightedScore(factors, { pay: 9 }).score).toBeNull();
  });
  it("ranks only scored offers", () => {
    const c = compareOffers({
      offers: [offer(), offer({ id: "o2", label: "Offer B" })],
      baseCurrency: "EUR",
      factors,
      ratings: { o1: { pay: 3 }, o2: { pay: 5 } },
      rates: {},
    });
    expect(c.ranking.map((r) => r.offerId)).toEqual(["o2", "o1"]);
  });
});
