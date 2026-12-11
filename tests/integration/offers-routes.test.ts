import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { seedJob } from "./tracker-seed";
import { GET as offersGET, POST as offersPOST } from "@/app/api/offers/route";
import { GET as offerGET, PATCH as offerPATCH, DELETE as offerDELETE } from "@/app/api/offers/[id]/route";
import { GET as negGET, POST as negPOST } from "@/app/api/offers/[id]/negotiation/route";
import { POST as comparePOST } from "@/app/api/offers/compare/route";
import { GET as scenariosGET, POST as scenariosPOST } from "@/app/api/offer-scenarios/route";
import { GET as scenarioGET, PATCH as scenarioPATCH, DELETE as scenarioDELETE } from "@/app/api/offer-scenarios/[id]/route";
import { GET as workspaceGET } from "@/app/api/jobs/[id]/application/route";
import { newId, nowIso } from "@/lib/util";

let me: ReturnType<typeof createTestUser>;
let other: ReturnType<typeof createTestUser>;

beforeEach(() => {
  me = createTestUser("Offer Owner");
  other = createTestUser("Other");
  actAs(me.token);
});

async function twoOffers() {
  const j1 = seedJob(me.user.id, { title: "PM", companyName: "Euro Co" });
  const j2 = seedJob(me.user.id, { title: "PM", companyName: "India Co" });
  const a = await callRoute(offersPOST as any, {
    body: { jobId: j1.jobId, label: "Euro Co offer", baseSalary: 6000, currency: "EUR", frequency: "monthly", bonus: { type: "percent", value: 10, guaranteed: false }, equity: { estimatedAnnualValue: null, vesting: "4y/1y cliff" }, deadline: "2026-12-20", netEstimate: { value: 4000, currency: "EUR", note: "My own estimate" }, setStatusOffer: true },
  });
  expect(a.status).toBe(200);
  // "XQZ" is not a covered currency: no rate can be found, so a manual rate is required.
  const b = await callRoute(offersPOST as any, { body: { jobId: j2.jobId, label: "India Co offer", baseSalary: 1500, currency: "XQZ", frequency: "hourly", hoursPerWeek: 40, bonus: { type: "fixed", value: 100000, guaranteed: true } } });
  expect(b.status).toBe(200);
  return { a: a.data.offer, b: b.data.offer, j1, j2 };
}

const factors = [
  { key: "pay", label: "Pay", weight: 3 },
  { key: "growth", label: "Growth", weight: 2 },
];

describe("offers (FR-27)", () => {
  it("records offers per job with manual net estimate labelled manual and a timeline event", async () => {
    const { a, j1 } = await twoOffers();
    expect(a.netEstimate).toMatchObject({ value: 4000, origin: "manual" });
    const ws = (await callRoute(workspaceGET as any, { params: { id: j1.jobId } })).data;
    expect(ws.offers.map((o: any) => o.id)).toContain(a.id);
    expect(ws.events.some((e: any) => e.type === "offer")).toBe(true);
    expect(ws.job.status).toBe("offer");
    const list = await callRoute(offersGET as any);
    expect(list.data.offers).toHaveLength(2);
    const upd = await callRoute(offerPATCH as any, { params: { id: a.id }, body: { notice: "3 months", currency: "eur" } });
    expect(upd.data.offer).toMatchObject({ notice: "3 months", currency: "EUR" });
    const bad = await callRoute(offerPATCH as any, { params: { id: a.id }, body: { currency: "EURO" } });
    expect(bad.status).toBe(400);
  });

  it("compares two offers; unavailable FX needs a manual rate and no rate is fabricated", async () => {
    const { a, b } = await twoOffers();
    const noRate = await callRoute(comparePOST as any, { body: { offerIds: [a.id, b.id], baseCurrency: "EUR", factors, ratings: { [a.id]: { pay: 4, growth: null }, [b.id]: { pay: null, growth: null } } } });
    expect(noRate.status).toBe(200);
    const c = noRate.data.comparison;
    expect(c.missingRates).toEqual(["XQZ"]);
    const rowA = c.rows.find((r: any) => r.offer.offerId === a.id);
    const rowB = c.rows.find((r: any) => r.offer.offerId === b.id);
    expect(rowA.offer.native.annualBase.value).toBe(72000);
    expect(rowA.offer.native.guaranteedCash.value).toBe(72000);
    expect(rowA.offer.native.variableTarget.value).toBe(7200);
    expect(rowA.offer.native.equityAnnual.value).toBeNull();
    expect(rowB.offer.native.annualBase.value).toBe(1500 * 40 * 52);
    expect(rowB.offer.base.annualBase.value).toBeNull();
    expect(rowB.offer.needsManualRate).toBe(true);
    expect(noRate.data.rates.XQZ).toBeNull();
    expect(rowA.score.score).toBe(4);
    expect(rowA.score.missingFactors).toEqual(["Growth"]);
    expect(rowB.score.score).toBeNull();
    expect(c.ranking.map((r: any) => r.offerId)).toEqual([a.id]);

    const manual = await callRoute(comparePOST as any, { body: { offerIds: [a.id, b.id], baseCurrency: "EUR", factors, ratings: {}, manualRates: { XQZ: { rate: 0.01, asOf: "2026-12-01", note: "Bank quote" } } } });
    const mb = manual.data.comparison.rows.find((r: any) => r.offer.offerId === b.id);
    expect(mb.offer.base.annualBase.value).toBeCloseTo(31200);
    expect(mb.offer.fx).toMatchObject({ origin: "manual", rate: 0.01, asOf: "2026-12-01", source: "Manual: Bank quote", pair: "XQZ/EUR" });

    const badRate = await callRoute(comparePOST as any, { body: { offerIds: [a.id, b.id], baseCurrency: "EUR", factors, ratings: {}, manualRates: { XQZ: { rate: 0.01, asOf: "" } } } });
    expect(badRate.status).toBe(400);
    const one = await callRoute(comparePOST as any, { body: { offerIds: [a.id], baseCurrency: "EUR", factors, ratings: {} } });
    expect(one.status).toBe(400);
  });

  it("uses a dated sourced rate when one is available and marks it stale when old", async () => {
    const { a } = await twoOffers();
    const j = seedJob(me.user.id);
    const usd = (await callRoute(offersPOST as any, { body: { jobId: j.jobId, label: "US offer", baseSalary: 100000, currency: "USD" } })).data.offer;
    db().insert(schema.fxRates).values({ id: newId(), base: "USD", quote: "EUR", rate: 0.9, asOf: "2026-01-02", source: "Frankfurter (European Central Bank reference rates)", retrievedAt: nowIso() }).run();
    const r = await callRoute(comparePOST as any, { body: { offerIds: [a.id, usd.id], baseCurrency: "EUR", factors, ratings: {} } });
    const row = r.data.comparison.rows.find((x: any) => x.offer.offerId === usd.id);
    expect(row.offer.fx).toMatchObject({ origin: "sourced", rate: 0.9, asOf: "2026-01-02", stale: true });
    expect(row.offer.base.annualBase.value).toBeCloseTo(90000);
  });

  it("saves and edits a scenario (weights, ratings, assumptions, manual FX)", async () => {
    const { a, b } = await twoOffers();
    const s = await callRoute(scenariosPOST as any, {
      body: { name: "Base case", offerIds: [a.id, b.id], baseCurrency: "EUR", factors, ratings: { [a.id]: { pay: 3, growth: 5 }, [b.id]: { pay: 4, growth: null } }, manualRates: { XQZ: { rate: 0.01, asOf: "2026-12-01" } }, assumptions: { notes: "Assume bonus pays 80%", variablePayoutPercent: { [a.id]: 80 } } },
    });
    expect(s.status).toBe(200);
    const id = s.data.scenario.id;
    expect(s.data.scenario.fx.XQZ).toMatchObject({ origin: "manual", rate: 0.01 });
    const rowA = s.data.comparison.rows.find((r: any) => r.offer.offerId === a.id);
    expect(rowA.offer.native.variableExpected.value).toBeCloseTo(5760);
    expect(rowA.score.score).toBeCloseTo((3 * 3 + 2 * 5) / 5);

    const edited = await callRoute(scenarioPATCH as any, { params: { id }, body: { factors: [{ key: "pay", label: "Pay", weight: 1 }, { key: "growth", label: "Growth", weight: 4 }], assumptions: { notes: "Updated", variablePayoutPercent: {} } } });
    expect(edited.status).toBe(200);
    expect(edited.data.scenario.factors[1].weight).toBe(4);
    expect(edited.data.scenario.fx.XQZ.origin).toBe("manual"); // manual rate kept
    const eA = edited.data.comparison.rows.find((r: any) => r.offer.offerId === a.id);
    expect(eA.score.score).toBeCloseTo((1 * 3 + 4 * 5) / 5);

    const got = await callRoute(scenarioGET as any, { params: { id } });
    expect(got.data.scenario.assumptions.notes).toBe("Updated");
    expect(got.data.comparison.unknowns.join(" ")).toMatch(/unrated factors/);
    expect((await callRoute(scenariosGET as any)).data.scenarios).toHaveLength(1);

    // deleting an offer removes it from the scenario; comparison then reports < 2 offers
    await callRoute(offerDELETE as any, { params: { id: b.id } });
    const after = await callRoute(scenarioGET as any, { params: { id } });
    expect(after.data.comparison).toBeNull();
    expect(after.data.warning).toMatch(/fewer than two/);
    expect((await callRoute(scenarioDELETE as any, { params: { id } })).status).toBe(200);
  });

  it("generates a negotiation plan via the fixture and saves it as a negotiation artifact", async () => {
    const { a } = await twoOffers();
    const evId = newId();
    db().insert(schema.evidence).values({ id: evId, userId: me.user.id, claim: "Led pricing redesign", status: "approved", source: "manual", createdAt: nowIso(), updatedAt: nowIso() } as any).run();
    const contract = "The employee may not work for any competitor for 24 months after leaving. Salary is reviewed annually.";
    const r = await callRoute(negPOST as any, { params: { id: a.id }, body: { marketNotes: "Peers report similar base", contractText: contract } });
    expect(r.status).toBe(200);
    const art = r.data.artifact;
    expect(art.type).toBe("negotiation");
    expect(art.inputVersion.offerId).toBe(a.id);
    expect(art.model).toBe("test-fixture");
    expect(art.promptVersion).toBe("negotiation_strategy@1");
    expect(art.warnings[0]).toMatch(/not legal/i);
    expect(art.sections.map((s: any) => s.key)).toEqual(["strategy", "talking_points", "draft_message", "questions", "clauses"]);
    expect(art.sections.find((s: any) => s.key === "talking_points").evidenceIds).toEqual([evId]);
    const clauses = art.inputVersion.structured.clausesToConfirm;
    expect(clauses[0].quote && contract.includes(clauses[0].quote)).toBe(true);
    const list = await callRoute(negGET as any, { params: { id: a.id } });
    expect(list.data.artifacts).toHaveLength(1);
    expect(list.data.disclaimer).toMatch(/not legal/i);
  });

  it("reports provider-not-configured for negotiation when no AI provider exists, while manual offer tracking still works", async () => {
    const { a } = await twoOffers();
    const prev = process.env.CAREEROS_FIXTURE_AI;
    process.env.CAREEROS_FIXTURE_AI = "0";
    try {
      const r = await callRoute(negPOST as any, { params: { id: a.id }, body: {} });
      expect(r.status).toBe(424);
      expect(r.data.error.code).toBe("provider_not_configured");
      const upd = await callRoute(offerPATCH as any, { params: { id: a.id }, body: { notes: "Still editable" } });
      expect(upd.status).toBe(200);
      expect((await callRoute(negGET as any, { params: { id: a.id } })).data.artifacts).toHaveLength(0);
    } finally {
      process.env.CAREEROS_FIXTURE_AI = prev;
    }
  });

  it("enforces ownership (404) on offers, scenarios and negotiation", async () => {
    const { a, b } = await twoOffers();
    const s = (await callRoute(scenariosPOST as any, { body: { name: "Mine", offerIds: [a.id, b.id], baseCurrency: "EUR", factors, ratings: {}, manualRates: { XQZ: { rate: 0.01, asOf: "2026-12-01" } } } })).data.scenario;
    actAs(other.token);
    expect((await callRoute(offerGET as any, { params: { id: a.id } })).status).toBe(404);
    expect((await callRoute(offerPATCH as any, { params: { id: a.id }, body: { notes: "x" } })).status).toBe(404);
    expect((await callRoute(offerDELETE as any, { params: { id: a.id } })).status).toBe(404);
    expect((await callRoute(negPOST as any, { params: { id: a.id }, body: {} })).status).toBe(404);
    expect((await callRoute(comparePOST as any, { body: { offerIds: [a.id, b.id], baseCurrency: "EUR", factors, ratings: {} } })).status).toBe(404);
    expect((await callRoute(scenarioGET as any, { params: { id: s.id } })).status).toBe(404);
    expect((await callRoute(scenarioPATCH as any, { params: { id: s.id }, body: { name: "x" } })).status).toBe(404);
    expect((await callRoute(offersGET as any)).data.offers).toHaveLength(0);
    const theirJob = seedJob(other.user.id);
    actAs(me.token);
    expect((await callRoute(offersPOST as any, { body: { jobId: theirJob.jobId, label: "x" } })).status).toBe(404);
    expect(db().select().from(schema.offers).where(eq(schema.offers.userId, other.user.id)).all()).toHaveLength(0);
  });
});
