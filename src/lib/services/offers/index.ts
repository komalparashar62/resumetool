import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "../../db";
import type { ArtifactSection } from "../../db/schema";
import { newId, nowIso } from "../../util";
import { badRequest } from "../../errors";
import { audit } from "../../audit";
import { findOwned, getOwned } from "../ownership";
import { getFxRate } from "../fx";
import { runStructured } from "../../ai/run";
import { system, untrusted } from "../../ai/prompts";
import { IdMap, formatContextForPrompt, loadApprovedContext } from "../context";
import { compareOffers, DEFAULT_FACTORS, manualRateError, type Factor, type FxEntry, type OfferTerms } from "../../offers/compare";
import { changeStatus, recordTimelineEvent } from "../tracker/applications";
import { ensurePrimaryApplication } from "../jobStatus";

type Offer = typeof schema.offers.$inferSelect;
type Scenario = typeof schema.offerScenarios.$inferSelect;

export interface OfferInput {
  jobId?: string | null;
  applicationId?: string | null;
  label: string;
  baseSalary?: number | null;
  currency?: string | null;
  frequency?: "annual" | "monthly" | "hourly";
  hoursPerWeek?: number | null;
  bonus?: { type: "fixed" | "percent" | "none"; value: number | null; guaranteed: boolean; note?: string | null } | null;
  equity?: { description?: string | null; estimatedAnnualValue: number | null; vesting?: string | null } | null;
  benefits?: string | null;
  leaveDays?: number | null;
  workModel?: string | null;
  probation?: string | null;
  notice?: string | null;
  relocation?: string | null;
  visa?: string | null;
  deadline?: string | null;
  notes?: string | null;
  /** Manual net (after-tax) estimate entered by the user; always labelled manual. */
  netEstimate?: { value: number | null; currency?: string | null; note?: string | null } | null;
  /** Explicit user choice to also move the application to "offer". */
  setStatusOffer?: boolean;
}

function offerView(o: Offer, jobs: Map<string, { title: string; companyName: string | null }>) {
  const j = o.jobId ? jobs.get(o.jobId) : null;
  return { ...o, jobTitle: j?.title ?? null, companyName: j?.companyName ?? null };
}

function jobMap(userId: string) {
  return new Map(
    getDb()
      .select({ id: schema.jobs.id, title: schema.jobs.title, companyName: schema.jobs.companyName })
      .from(schema.jobs)
      .where(eq(schema.jobs.userId, userId))
      .all()
      .map((j) => [j.id, j]),
  );
}

export function listOffers(userId: string, opts: { jobId?: string | null } = {}) {
  const where = opts.jobId ? and(eq(schema.offers.userId, userId), eq(schema.offers.jobId, opts.jobId)) : eq(schema.offers.userId, userId);
  const jobs = jobMap(userId);
  return getDb().select().from(schema.offers).where(where).orderBy(desc(schema.offers.createdAt)).all().map((o) => offerView(o, jobs));
}

export function getOffer(userId: string, id: string) {
  return getOwned(schema.offers, id, userId, "Offer");
}

function normalizeOfferFields(input: Partial<OfferInput>) {
  const out: Partial<typeof schema.offers.$inferInsert> = {};
  if (input.label !== undefined) {
    if (!input.label.trim()) throw badRequest("Label is required");
    out.label = input.label.trim();
  }
  if (input.baseSalary !== undefined) {
    if (input.baseSalary !== null && (!Number.isFinite(input.baseSalary) || input.baseSalary < 0)) throw badRequest("Base salary must be a non-negative number");
    out.baseSalary = input.baseSalary;
  }
  if (input.currency !== undefined) {
    const c = input.currency?.trim().toUpperCase() || null;
    if (c && !/^[A-Z]{3}$/.test(c)) throw badRequest("Currency must be a 3-letter ISO code (e.g. EUR)");
    out.currency = c;
  }
  if (input.frequency !== undefined) out.frequency = input.frequency;
  if (input.hoursPerWeek !== undefined) {
    if (input.hoursPerWeek !== null && (!(input.hoursPerWeek > 0) || input.hoursPerWeek > 168)) throw badRequest("Hours per week must be between 0 and 168");
    out.hoursPerWeek = input.hoursPerWeek;
  }
  if (input.bonus !== undefined) out.bonus = input.bonus;
  if (input.equity !== undefined) out.equity = input.equity;
  for (const k of ["benefits", "workModel", "probation", "notice", "relocation", "visa", "notes"] as const) {
    if (input[k] !== undefined) out[k] = input[k]?.trim() || null;
  }
  if (input.leaveDays !== undefined) out.leaveDays = input.leaveDays;
  if (input.deadline !== undefined) {
    if (input.deadline && !/^\d{4}-\d{2}-\d{2}/.test(input.deadline)) throw badRequest("Deadline must be a date (YYYY-MM-DD)");
    out.deadline = input.deadline || null;
  }
  if (input.netEstimate !== undefined) {
    out.netEstimate = input.netEstimate && input.netEstimate.value !== null ? { value: input.netEstimate.value, currency: input.netEstimate.currency?.toUpperCase() ?? null, origin: "manual", note: input.netEstimate.note ?? "Manual estimate entered by the user", date: nowIso().slice(0, 10) } : null;
  }
  return out;
}

export function createOffer(userId: string, input: OfferInput) {
  let jobId: string | null = null;
  let applicationId: string | null = null;
  if (input.jobId) {
    const job = getOwned(schema.jobs, input.jobId, userId, "Job");
    jobId = job.id;
    if (input.applicationId) {
      const app = getOwned(schema.applications, input.applicationId, userId, "Application");
      if (app.jobId !== job.id) throw badRequest("That application belongs to another job");
      applicationId = app.id;
    } else applicationId = ensurePrimaryApplication(userId, job.id).id;
  }
  const fields = normalizeOfferFields(input);
  if (!fields.label) throw badRequest("Label is required");
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.offers)
    .values({ frequency: "annual", ...fields, label: fields.label, id, userId, jobId, applicationId, createdAt: now, updatedAt: now })
    .run();
  if (jobId) {
    recordTimelineEvent(userId, { applicationId, jobId, type: "offer", payload: { action: "recorded", offerId: id, label: fields.label, deadline: fields.deadline ?? null } });
    if (input.setStatusOffer) changeStatus(userId, jobId, { status: "offer", applicationId, reason: "Offer received" });
  }
  audit(userId, "offers.create", "offer", id);
  return getOffer(userId, id);
}

export function updateOffer(userId: string, id: string, patch: Partial<OfferInput>) {
  const o = getOffer(userId, id);
  const fields = normalizeOfferFields(patch);
  if (Object.keys(fields).length) {
    getDb()
      .update(schema.offers)
      .set({ ...fields, updatedAt: nowIso() })
      .where(eq(schema.offers.id, o.id))
      .run();
  }
  if (patch.setStatusOffer && o.jobId) changeStatus(userId, o.jobId, { status: "offer", applicationId: o.applicationId, reason: "Offer received" });
  return getOffer(userId, o.id);
}

export function deleteOffer(userId: string, id: string) {
  const o = getOffer(userId, id);
  const db = getDb();
  db.delete(schema.offers).where(eq(schema.offers.id, o.id)).run();
  // Remove the offer from saved scenarios so they never reference a missing offer.
  for (const s of db.select().from(schema.offerScenarios).where(eq(schema.offerScenarios.userId, userId)).all()) {
    if (!s.offerIds.includes(o.id)) continue;
    const ratings = { ...s.ratings };
    delete ratings[o.id];
    db.update(schema.offerScenarios)
      .set({ offerIds: s.offerIds.filter((x) => x !== o.id), ratings, updatedAt: nowIso() })
      .where(eq(schema.offerScenarios.id, s.id))
      .run();
  }
  if (o.jobId) recordTimelineEvent(userId, { applicationId: o.applicationId, jobId: o.jobId, type: "offer", payload: { action: "deleted", offerId: o.id, label: o.label } });
  audit(userId, "offers.delete", "offer", o.id);
  return { ok: true };
}

// ───────────────────────────── Comparison & scenarios ─────────────────────────────

export interface ManualRate {
  rate: number;
  asOf: string;
  note?: string | null;
}

export interface CompareInput {
  offerIds: string[];
  baseCurrency: string;
  factors: Factor[];
  ratings: Record<string, Record<string, number | null>>;
  manualRates?: Record<string, ManualRate>; // currency → manual rate into base
  assumptions?: { notes?: string | null; variablePayoutPercent?: Record<string, number | null> };
}

function toTerms(o: Offer): OfferTerms {
  return { id: o.id, label: o.label, baseSalary: o.baseSalary, currency: o.currency, frequency: o.frequency, hoursPerWeek: o.hoursPerWeek, bonus: o.bonus ?? null, equity: o.equity ?? null, netEstimate: o.netEstimate ?? null };
}

function validateCompareInput(input: CompareInput) {
  const ids = [...new Set(input.offerIds)];
  if (ids.length < 2) throw badRequest("Choose at least two offers to compare");
  if (!/^[A-Z]{3}$/.test(input.baseCurrency.toUpperCase())) throw badRequest("Base currency must be a 3-letter ISO code");
  const keys = new Set<string>();
  for (const f of input.factors) {
    if (!f.key.trim() || !f.label.trim()) throw badRequest("Each factor needs a key and label");
    if (keys.has(f.key)) throw badRequest(`Duplicate factor ${f.key}`);
    keys.add(f.key);
    if (!Number.isFinite(f.weight) || f.weight < 0) throw badRequest(`Weight for ${f.label} must be zero or positive`);
  }
  for (const [offerId, r] of Object.entries(input.ratings)) {
    for (const [k, v] of Object.entries(r)) {
      if (v !== null && (!Number.isFinite(v) || v < 1 || v > 5)) throw badRequest(`Rating for ${k} on offer ${offerId} must be 1–5 or unknown`);
    }
  }
  for (const [cur, m] of Object.entries(input.manualRates ?? {})) {
    if (!/^[A-Z]{3}$/.test(cur)) throw badRequest(`Invalid currency code ${cur}`);
    const err = manualRateError(m.rate, m.asOf);
    if (err) throw badRequest(`${cur}: ${err}`);
  }
  return ids;
}

/**
 * Compute a side-by-side comparison. Rates: a manual rate the user entered wins; otherwise a dated
 * reference rate from getFxRate; otherwise a previously saved sourced rate (marked stale by date);
 * otherwise the currency is reported as missing and a manual rate is required. Rates are never invented.
 */
export async function computeComparison(userId: string, input: CompareInput, saved?: Scenario["fx"]) {
  const ids = validateCompareInput(input);
  const base = input.baseCurrency.toUpperCase();
  const offers = ids.map((id) => getOffer(userId, id));
  const currencies = [...new Set(offers.map((o) => o.currency?.toUpperCase()).filter((c): c is string => !!c && c !== base))];
  const rates: Record<string, FxEntry | null> = {};
  for (const cur of currencies) {
    const manual = input.manualRates?.[cur];
    if (manual) {
      rates[cur] = { rate: manual.rate, asOf: manual.asOf, source: manual.note?.trim() ? `Manual: ${manual.note.trim()}` : "Manual rate entered by user", origin: "manual", stale: false };
      continue;
    }
    const live = await getFxRate(cur, base);
    if (live) {
      rates[cur] = { rate: live.rate, asOf: live.asOf, source: live.source, origin: "sourced", stale: live.stale };
      continue;
    }
    const prev = saved?.[cur];
    if (prev && prev.origin === "sourced") {
      rates[cur] = { ...prev, stale: Date.now() - Date.parse(prev.asOf) > 7 * 86400_000 };
      continue;
    }
    rates[cur] = null;
  }
  const comparison = compareOffers({
    offers: offers.map(toTerms),
    baseCurrency: base,
    factors: input.factors,
    ratings: input.ratings,
    rates,
    variablePayoutPercent: input.assumptions?.variablePayoutPercent ?? {},
  });
  return { comparison, rates, offers: listOffers(userId).filter((o) => ids.includes(o.id)) };
}

export interface ScenarioInput extends CompareInput {
  name: string;
}

function scenarioFx(rates: Record<string, FxEntry | null>) {
  const fx: Scenario["fx"] = {};
  for (const [cur, r] of Object.entries(rates)) if (r) fx[cur] = { rate: r.rate, asOf: r.asOf, source: r.source, origin: r.origin };
  return fx;
}

export function listScenarios(userId: string) {
  return getDb().select().from(schema.offerScenarios).where(eq(schema.offerScenarios.userId, userId)).orderBy(desc(schema.offerScenarios.updatedAt)).all();
}

export function getScenario(userId: string, id: string) {
  return getOwned(schema.offerScenarios, id, userId, "Scenario");
}

function scenarioToCompareInput(s: Scenario): CompareInput {
  const manualRates: Record<string, ManualRate> = {};
  for (const [cur, r] of Object.entries(s.fx ?? {})) if (r.origin === "manual") manualRates[cur] = { rate: r.rate, asOf: r.asOf, note: r.source.replace(/^Manual: /, "").replace(/^Manual rate entered by user$/, "") || null };
  const a = (s.assumptions ?? {}) as CompareInput["assumptions"];
  return { offerIds: s.offerIds, baseCurrency: s.baseCurrency, factors: s.factors, ratings: s.ratings, manualRates, assumptions: a };
}

export async function getScenarioWithComparison(userId: string, id: string) {
  const s = getScenario(userId, id);
  if (s.offerIds.length < 2) return { scenario: s, comparison: null, rates: {}, offers: [], warning: "This scenario has fewer than two offers (an offer may have been deleted). Add another offer to compare." };
  const r = await computeComparison(userId, scenarioToCompareInput(s), s.fx);
  return { scenario: s, ...r, warning: null };
}

export async function createScenario(userId: string, input: ScenarioInput) {
  if (!input.name.trim()) throw badRequest("Scenario name is required");
  const r = await computeComparison(userId, input);
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.offerScenarios)
    .values({
      id,
      userId,
      name: input.name.trim(),
      offerIds: [...new Set(input.offerIds)],
      baseCurrency: input.baseCurrency.toUpperCase(),
      factors: input.factors,
      ratings: input.ratings,
      fx: scenarioFx(r.rates),
      assumptions: (input.assumptions ?? {}) as Record<string, unknown>,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "offers.scenario_create", "offer_scenario", id);
  return { scenario: getScenario(userId, id), ...r };
}

export async function updateScenario(userId: string, id: string, patch: Partial<ScenarioInput>) {
  const s = getScenario(userId, id);
  const merged: ScenarioInput = { name: patch.name ?? s.name, ...scenarioToCompareInput(s), ...stripUndefined(patch) } as ScenarioInput;
  if (!merged.name.trim()) throw badRequest("Scenario name is required");
  const r = await computeComparison(userId, merged, s.fx);
  getDb()
    .update(schema.offerScenarios)
    .set({
      name: merged.name.trim(),
      offerIds: [...new Set(merged.offerIds)],
      baseCurrency: merged.baseCurrency.toUpperCase(),
      factors: merged.factors,
      ratings: merged.ratings,
      fx: scenarioFx(r.rates),
      assumptions: (merged.assumptions ?? {}) as Record<string, unknown>,
      updatedAt: nowIso(),
    })
    .where(eq(schema.offerScenarios.id, s.id))
    .run();
  return { scenario: getScenario(userId, s.id), ...r };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export function deleteScenario(userId: string, id: string) {
  const s = getScenario(userId, id);
  getDb().delete(schema.offerScenarios).where(eq(schema.offerScenarios.id, s.id)).run();
  return { ok: true };
}

export { DEFAULT_FACTORS };

// ───────────────────────────── Negotiation (AI) ─────────────────────────────

export const NegotiationSchema = z.object({
  strategy: z.object({ summary: z.string(), priorities: z.array(z.string()), tradeoffs: z.array(z.string()) }),
  talkingPoints: z.array(z.object({ text: z.string(), evidence: z.array(z.string()) })),
  draftMessage: z.string(),
  questionsToClarify: z.array(z.string()),
  clausesToConfirm: z.array(z.object({ clause: z.string(), quote: z.string().nullable(), concern: z.string() })),
  assumptions: z.array(z.string()),
  unknowns: z.array(z.string()),
});
export type NegotiationOutput = z.infer<typeof NegotiationSchema>;

export const NOT_LEGAL_ADVICE = "This is not legal, tax or financial advice. Clauses listed for confirmation should be reviewed with a qualified professional before you rely on them.";

function offerTermsText(o: Offer) {
  const b = o.bonus;
  const e = o.equity;
  const lines = [
    `Label: ${o.label}`,
    `Base salary: ${o.baseSalary ?? "unknown"} ${o.currency ?? "(currency unknown)"} per ${o.frequency === "annual" ? "year" : o.frequency === "monthly" ? "month" : "hour"}${o.frequency === "hourly" ? ` at ${o.hoursPerWeek ?? "unknown"} hours/week` : ""}`,
    `Bonus: ${!b || b.type === "none" ? "none recorded" : `${b.type === "percent" ? `${b.value ?? "unknown"}% of base` : `${b.value ?? "unknown"} fixed`}, ${b.guaranteed ? "guaranteed" : "not guaranteed"}${b.note ? ` (${b.note})` : ""}`}`,
    `Equity: ${!e ? "none recorded" : `${e.description ?? "no description"}; user's annual value estimate ${e.estimatedAnnualValue ?? "unknown"}; vesting ${e.vesting ?? "unknown"}`}`,
    `Benefits: ${o.benefits ?? "unknown"}`,
    `Leave days: ${o.leaveDays ?? "unknown"}`,
    `Work model: ${o.workModel ?? "unknown"}`,
    `Probation: ${o.probation ?? "unknown"}`,
    `Notice: ${o.notice ?? "unknown"}`,
    `Relocation: ${o.relocation ?? "unknown"}`,
    `Visa: ${o.visa ?? "unknown"}`,
    `Decision deadline: ${o.deadline ?? "unknown"}`,
  ];
  return lines.join("\n");
}

export interface NegotiationInput {
  marketNotes?: string | null;
  contractText?: string | null;
  goals?: string | null;
}

/** Generate a negotiation strategy, draft message, clarifying questions and clauses to confirm. Saved as an `artifacts` row (type "negotiation"). */
export async function generateNegotiation(userId: string, offerId: string, input: NegotiationInput) {
  const offer = getOffer(userId, offerId);
  const job = offer.jobId ? findOwned(schema.jobs, offer.jobId, userId) : null;
  const ids = new IdMap();
  const ctx = loadApprovedContext(userId);
  const facts = formatContextForPrompt(ctx, ids);
  const evidenceAliases = ctx.evidence.map((e) => ids.aliasOf(e.id)).filter((a): a is string => !!a);
  const contract = input.contractText?.trim() || null;
  const prompt = [
    facts,
    `OFFER TERMS (entered by the user):\n${offerTermsText(offer)}`,
    job ? `ROLE: ${job.title}${job.companyName ? ` at ${job.companyName}` : ""}` : "ROLE: not linked to a saved job",
    input.goals?.trim() ? untrusted("user_goals", input.goals) : "USER GOALS: none stated",
    input.marketNotes?.trim() ? untrusted("market_notes", input.marketNotes) : "MARKET NOTES: none provided — do not state market figures.",
    contract ? untrusted("contract_text", contract) : "CONTRACT TEXT: not provided — clausesToConfirm must be empty.",
  ].join("\n\n");
  const r = await runStructured(
    userId,
    {
      workflow: "negotiation_strategy",
      schemaName: "negotiation_strategy",
      system: system(
        `Prepare an offer negotiation plan for the user. Output: strategy (summary, priorities, trade-offs), talking points each citing approved evidence aliases (EV…) only where relevant, a polite draft message the user can edit and send themselves, questions to clarify with the employer, and clauses from the provided contract text that need professional confirmation (quote the exact contract text, or null if not quotable). Do not invent market data, salary figures, exchange rates or tax rates — use only the user's market notes; if none, say market data is unknown. Contract review is not legal advice: flag clauses for confirmation, never give definitive legal conclusions. List assumptions and unknowns.`,
      ),
      prompt,
      schema: NegotiationSchema,
      fixtureInput: { offerLabel: offer.label, company: job?.companyName ?? null, evidenceAliases, hasMarketNotes: !!input.marketNotes?.trim(), contractExcerpt: contract ? contract.slice(0, 120) : null },
    },
    {
      promptVersion: "negotiation_strategy@1",
      jobId: offer.jobId,
      inputRefs: { offerId: offer.id },
      validate: (d: NegotiationOutput) => d.talkingPoints.flatMap((t) => ids.unknown(t.evidence, "EV").map((a) => `unknown evidence id ${a}`)),
    },
  );
  const d = r.data;
  const warnings = [NOT_LEGAL_ADVICE];
  // Deterministic check: clause quotes must appear verbatim in the pasted contract text.
  const clauses = d.clausesToConfirm.map((c) => {
    if (c.quote && (!contract || !contract.includes(c.quote))) {
      warnings.push(`A quoted clause could not be found in the contract text and was unlinked: “${c.quote.slice(0, 80)}”`);
      return { ...c, quote: null };
    }
    return c;
  });
  if (!contract && clauses.length) warnings.push("Clauses were suggested without contract text; treat them as questions only.");
  const allEvidence = [...new Set(d.talkingPoints.flatMap((t) => ids.resolveAll(t.evidence)))];
  const section = (key: string, title: string, content: string, evidenceIds: string[] = []): ArtifactSection => ({ key, title, content, sourceIds: [], evidenceIds, isHypothetical: false });
  const sections: ArtifactSection[] = [
    section("strategy", "Strategy", [d.strategy.summary, d.strategy.priorities.length ? `Priorities:\n${d.strategy.priorities.map((p) => `- ${p}`).join("\n")}` : "", d.strategy.tradeoffs.length ? `Trade-offs:\n${d.strategy.tradeoffs.map((p) => `- ${p}`).join("\n")}` : ""].filter(Boolean).join("\n\n")),
    section("talking_points", "Talking points", d.talkingPoints.map((t) => `- ${t.text}${t.evidence.length ? ` [${t.evidence.join(", ")}]` : ""}`).join("\n"), allEvidence),
    section("draft_message", "Draft message (review before sending yourself)", d.draftMessage),
    section("questions", "Questions to clarify", d.questionsToClarify.map((q) => `- ${q}`).join("\n")),
    section("clauses", "Clauses needing professional confirmation (not legal advice)", clauses.map((c) => `- ${c.clause}${c.quote ? `\n  Quote: “${c.quote}”` : ""}\n  Why: ${c.concern}`).join("\n") || "None identified."),
  ];
  const prior = getDb()
    .select({ id: schema.artifacts.id, version: schema.artifacts.version, inputVersion: schema.artifacts.inputVersion })
    .from(schema.artifacts)
    .where(and(eq(schema.artifacts.userId, userId), eq(schema.artifacts.type, "negotiation")))
    .orderBy(desc(schema.artifacts.version))
    .all()
    .filter((a) => a.inputVersion?.offerId === offer.id);
  const now = nowIso();
  const id = newId();
  getDb()
    .insert(schema.artifacts)
    .values({
      id,
      userId,
      type: "negotiation",
      jobId: offer.jobId,
      title: `Negotiation plan — ${offer.label}`,
      subject: offer.label,
      sections,
      inputVersion: { offerId: offer.id, offerUpdatedAt: offer.updatedAt, hasMarketNotes: !!input.marketNotes?.trim(), hasContractText: !!contract, isFixture: r.isFixture, structured: { ...d, clausesToConfirm: clauses, talkingPoints: d.talkingPoints.map((t) => ({ text: t.text, evidence: t.evidence, evidenceIds: ids.resolveAll(t.evidence) })) } },
      assumptions: d.assumptions,
      unknowns: d.unknowns,
      warnings,
      version: (prior[0]?.version ?? 0) + 1,
      parentId: prior[0]?.id ?? null,
      model: r.model,
      promptVersion: r.promptVersion,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  audit(userId, "offers.negotiation_generate", "artifact", id, { offerId: offer.id });
  return getOwned(schema.artifacts, id, userId, "Artifact");
}

export function listNegotiations(userId: string, offerId: string) {
  const offer = getOffer(userId, offerId);
  return getDb()
    .select()
    .from(schema.artifacts)
    .where(and(eq(schema.artifacts.userId, userId), eq(schema.artifacts.type, "negotiation")))
    .orderBy(desc(schema.artifacts.createdAt))
    .all()
    .filter((a) => a.inputVersion?.offerId === offer.id)
    .map((a) => ({ ...a, stale: a.stale || a.inputVersion?.offerUpdatedAt !== offer.updatedAt }));
}
