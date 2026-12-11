import { describe, it, expect } from "vitest";
import { computeComparison, convert, isFxStale, FIELD_GROSS, FIELD_EXPENSES, FIELD_TAX } from "@/lib/research/comparison";

const now = new Date("2026-12-08T12:00:00Z");

describe("FX conversion and staleness", () => {
  it("converts only with a known rate and never invents one", () => {
    expect(convert(100, "EUR", "EUR", {})).toBe(100);
    expect(convert(100, "INR", "EUR", {})).toBeNull();
    expect(convert(1000, "INR", "EUR", { INR: { rate: 0.011, asOf: "2026-12-07", source: "ECB", origin: "sourced" } })).toBe(11);
    expect(convert(null, "INR", "EUR", {})).toBeNull();
  });
  it("labels sourced rates older than 7 days as stale; manual rates are never 'stale sourced'", () => {
    expect(isFxStale({ asOf: "2026-12-05", origin: "sourced" }, now)).toBe(false);
    expect(isFxStale({ asOf: "2026-11-20", origin: "sourced" }, now)).toBe(true);
    expect(isFxStale({ asOf: "2020-01-01", origin: "manual" }, now)).toBe(false);
  });
});

describe("comparison math", () => {
  const inputs = {
    DE: { [FIELD_GROSS]: { value: 80000, currency: "EUR", origin: "manual" as const }, [FIELD_TAX]: { value: 35, origin: "manual" as const }, [FIELD_EXPENSES]: { value: 30000, currency: "EUR", origin: "manual" as const } },
    IN: { [FIELD_GROSS]: { value: 3000000, currency: "INR", origin: "manual" as const }, [FIELD_EXPENSES]: { value: 900000, currency: "INR", origin: "estimate" as const } },
  };

  it("computes net and remainder only from a manual tax assumption", () => {
    const [de, ind] = computeComparison({ countries: ["DE", "IN"], baseCurrency: "EUR", inputs, fx: {}, now });
    expect(de.gross).toMatchObject({ native: 80000, base: 80000, origin: "manual" });
    expect(de.taxRate).toMatchObject({ value: 35, origin: "manual" });
    expect(de.net).toMatchObject({ native: 52000, base: 52000, origin: "estimate" });
    expect(de.remainder).toMatchObject({ native: 22000, base: 22000, origin: "estimate" });
    expect(ind.net).toMatchObject({ native: null, origin: "unknown" });
    expect(ind.remainder.origin).toBe("unknown");
    expect(ind.gross.base).toBeNull();
    expect(ind.expenses.origin).toBe("estimate");
    expect(ind.warnings.join(" ")).toMatch(/No exchange rate for INR/);
  });

  it("converts with a dated rate and flags stale or manual rates", () => {
    const rows = computeComparison({ countries: ["DE", "IN"], baseCurrency: "EUR", inputs: { ...inputs, IN: { ...inputs.IN, [FIELD_TAX]: { value: 20, origin: "manual" } } }, fx: { INR: { rate: 0.01, asOf: "2026-11-01", source: "ECB", origin: "sourced" } }, now });
    const ind = rows[1];
    expect(ind.gross.base).toBe(30000);
    expect(ind.net.base).toBe(24000);
    expect(ind.remainder.base).toBe(15000);
    expect(ind.fx).toMatchObject({ currency: "INR", stale: true, origin: "sourced" });
    expect(ind.warnings.join(" ")).toMatch(/older than 7 days/);
    const manual = computeComparison({ countries: ["IN"], baseCurrency: "EUR", inputs, fx: { INR: { rate: 0.0105, asOf: "2026-12-08", source: "Manual", origin: "manual" } }, now })[0];
    expect(manual.fx).toMatchObject({ origin: "manual", stale: false });
  });

  it("ignores a non-manual tax value (no estimated tax without a manual assumption)", () => {
    const [row] = computeComparison({ countries: ["DE"], baseCurrency: "EUR", inputs: { DE: { [FIELD_GROSS]: { value: 1000, currency: "EUR", origin: "manual" }, [FIELD_TAX]: { value: 30, origin: "sourced" } } }, fx: {}, now });
    expect(row.taxRate.origin).toBe("unknown");
    expect(row.net.native).toBeNull();
  });
});
