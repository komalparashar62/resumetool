import { describe, it, expect } from "vitest";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { newId } from "@/lib/util";
import { GET as overviewRoute } from "@/app/api/countries/route";
import { GET as countryGet, POST as countryPost } from "@/app/api/countries/[country]/route";
import { GET as listScenarios, POST as createScenarioRoute } from "@/app/api/comparisons/route";
import { GET as getScenario, PUT as putScenario, DELETE as deleteScenarioRoute } from "@/app/api/comparisons/[id]/route";

const scenarioBody = (over: any = {}) => ({
  name: "Germany vs India",
  countries: ["DE", "India"],
  baseCurrency: "EUR",
  inputs: {
    DE: { grossCompensation: { value: 80000, currency: "EUR", origin: "manual" }, taxRatePercent: { value: 35, origin: "manual" }, householdExpenses: { value: 30000, currency: "EUR", origin: "manual" } },
    IN: { grossCompensation: { value: 3000000, currency: "INR", origin: "manual" }, householdExpenses: { value: 900000, currency: "INR", origin: "estimate" } },
  },
  priorities: ["Air quality", "Visa stability"],
  ...over,
});

describe("international comparison (FR-19)", () => {
  it("lists the nine target countries plus user-defined ones", async () => {
    const { token } = createTestUser();
    actAs(token);
    const r = await callRoute(overviewRoute as any);
    expect(r.data.countries.filter((c: any) => c.isDefault).map((c: any) => c.code).sort()).toEqual(["AE", "AU", "CA", "DE", "IN", "NL", "SG", "UK", "US"]);
    await callRoute(countryPost as any, { params: { country: encodeURIComponent("Lisbon, Portugal") }, body: {} });
    const r2 = await callRoute(overviewRoute as any);
    expect(r2.data.countries.some((c: any) => c.code === "Lisbon, Portugal" && !c.isDefault)).toBe(true);
  });

  it("researches a country with sourced findings, no visa-eligibility claims and unknown taxes", async () => {
    const { token } = createTestUser();
    actAs(token);
    const r = await callRoute(countryPost as any, { params: { country: "DE" }, body: {} });
    expect(r.status).toBe(200);
    const v = r.data.current;
    expect(v.status).toBe("succeeded");
    expect(r.data.name).toBe("Germany");
    expect(v.findings.some((f: any) => /you are eligible/i.test(f.claim))).toBe(false);
    expect(v.unknowns.some((u: string) => /Personal visa eligibility cannot be determined/.test(u))).toBe(true);
    expect(v.findings.some((f: any) => f.section === "taxes")).toBe(false);
    expect(v.unknowns.some((u: string) => u.startsWith("Taxes: unknown"))).toBe(true);
    const visa = v.findings.find((f: any) => f.section === "visa");
    expect(visa.sourceIds.length).toBe(1);
    expect(visa.eventDate).toBe("2026-01-01");
    expect(v.findings.find((f: any) => f.section === "cost_of_living").jurisdiction).toBe("Capital region");
    expect(r.data.sources.every((s: any) => s.isFixture && s.retrievedAt)).toBe(true);
  });

  it("stores an explicit failed version when search is unavailable", async () => {
    const { token } = createTestUser();
    actAs(token);
    const orig = process.env.CAREEROS_FIXTURE_AI;
    process.env.CAREEROS_FIXTURE_AI = "0";
    try {
      const r = await callRoute(countryPost as any, { params: { country: "SG" }, body: {} });
      expect(r.data.current.status).toBe("failed");
      expect(r.data.current.error).toMatch(/Web search is not configured/);
      const p = await callRoute(countryPost as any, { params: { country: "SG" }, body: { pastedSources: [{ url: "https://www.mom.gov.sg/passes", title: "MOM passes", text: "Employment Pass information." }] } });
      expect(p.data.current.status).toBe("partial");
      expect(p.data.sources[0]).toMatchObject({ origin: "user", kind: "regulator" });
      expect(p.data.versions.length).toBe(2);
    } finally {
      process.env.CAREEROS_FIXTURE_AI = orig;
    }
  });

  it("compares two countries side-by-side without fabricated rates; manual values and stale rates labelled", async () => {
    const { token } = createTestUser();
    actAs(token);
    const created = await callRoute(createScenarioRoute as any, { body: scenarioBody() });
    expect(created.status).toBe(200);
    const id = created.data.scenario.id;
    expect(created.data.scenario.countries).toEqual(["DE", "IN"]);

    const v = (await callRoute(getScenario as any, { params: { id } })).data;
    expect(v.rows.length).toBe(2);
    const [de, ind] = v.rows;
    expect(de.gross).toMatchObject({ native: 80000, base: 80000, origin: "manual" });
    expect(de.net).toMatchObject({ native: 52000, origin: "estimate" });
    expect(de.remainder.base).toBe(22000);
    expect(ind.net.origin).toBe("unknown");
    expect(ind.gross.base).toBeNull(); // no rate available → not converted, never invented
    expect(v.missingRates).toEqual(["INR"]);
    expect(v.fx.INR).toBeNull();

    // A cached reference rate older than 7 days is used but visibly stale.
    const old = new Date(Date.now() - 20 * 86400_000).toISOString();
    db().insert(schema.fxRates).values({ id: newId(), base: "INR", quote: "EUR", rate: 0.011, asOf: old.slice(0, 10), source: "Frankfurter (European Central Bank reference rates)", retrievedAt: old }).run();
    const v2 = (await callRoute(getScenario as any, { params: { id } })).data;
    expect(v2.fx.INR).toMatchObject({ origin: "sourced", stale: true, rate: 0.011 });
    expect(v2.rows[1].gross.base).toBe(33000);
    expect(v2.rows[1].warnings.join(" ")).toMatch(/older than 7 days/);

    // A manual rate overrides and is labelled manual.
    const v3 = (await callRoute(putScenario as any, { params: { id }, body: scenarioBody({ manualFx: { INR: { rate: 0.0105 } } }) })).data;
    expect(v3.fx.INR).toMatchObject({ origin: "manual", stale: false, source: "Manual rate entered by you" });
    expect(v3.rows[1].gross.base).toBe(31500);

    // Tax can only be a manual assumption; a "sourced" value without your source is downgraded to manual.
    const v4 = (await callRoute(putScenario as any, { params: { id }, body: scenarioBody({ inputs: { DE: { grossCompensation: { value: 1000, currency: "EUR", origin: "sourced", sourceId: "not-mine" } } } }) })).data;
    expect(v4.scenario.inputs.DE.grossCompensation.origin).toBe("manual");

    expect((await callRoute(listScenarios as any)).data.scenarios.length).toBe(1);
  });

  it("validates input and denies other users (404)", async () => {
    const { token } = createTestUser();
    actAs(token);
    expect((await callRoute(createScenarioRoute as any, { body: scenarioBody({ countries: ["DE"] }) })).status).toBe(400);
    expect((await callRoute(createScenarioRoute as any, { body: scenarioBody({ countries: ["DE", "Germany"] }) })).status).toBe(400);
    expect((await callRoute(createScenarioRoute as any, { body: scenarioBody({ baseCurrency: "EURO" }) })).status).toBe(400);
    const id = (await callRoute(createScenarioRoute as any, { body: scenarioBody() })).data.scenario.id;
    const v = (await callRoute(countryPost as any, { params: { country: "UK" }, body: {} })).data;
    const other = createTestUser();
    actAs(other.token);
    expect((await callRoute(getScenario as any, { params: { id } })).status).toBe(404);
    expect((await callRoute(putScenario as any, { params: { id }, body: scenarioBody() })).status).toBe(404);
    expect((await callRoute(deleteScenarioRoute as any, { params: { id } })).status).toBe(404);
    expect((await callRoute(countryGet as any, { params: { country: "UK" }, url: `/x?versionId=${v.current.id}` })).status).toBe(404);
    expect((await callRoute(countryGet as any, { params: { country: "UK" } })).data.current).toBeNull();
    actAs(token);
    expect((await callRoute(deleteScenarioRoute as any, { params: { id } })).status).toBe(200);
  });
});
