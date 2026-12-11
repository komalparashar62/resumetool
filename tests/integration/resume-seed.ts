/** Test-only seeding of approved career facts and an analysed job for resume integration tests. */
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { recordEvidenceRevision } from "@/lib/services/context";
import { newId, nowIso } from "@/lib/util";

const fact = () => ({ status: "approved" as const, source: "manual" as const, approvedAt: nowIso(), createdAt: nowIso(), updatedAt: nowIso() });

export function seedProfile(userId: string) {
  const db = getDb();
  db.update(schema.profiles)
    .set({ fullName: "Asha Rao", email: "asha.rao@example.test", phone: "+44 20 7946 0000", city: "London", country: "United Kingdom", headline: "Senior product manager", links: [{ label: "LinkedIn", url: "https://linkedin.com/in/asharao" }], updatedAt: nowIso() })
    .where(eq(schema.profiles.userId, userId))
    .run();
  const exCurrent = newId();
  const exOld = newId();
  db.insert(schema.experiences).values({ id: exOld, userId, employer: "Beta Corp", title: "Product Analyst", location: "Leeds, UK", startDate: "2018-01", endDate: "2021-02", isCurrent: false, ...fact() }).run();
  db.insert(schema.experiences).values({ id: exCurrent, userId, employer: "Acme Ltd", title: "Senior Product Manager", location: "London, UK", startDate: "2021-03", endDate: null, isCurrent: true, ...fact() }).run();
  const projMeasured = newId();
  const projDesign = newId();
  db.insert(schema.projects).values({ id: projMeasured, userId, experienceId: exCurrent, name: "Checkout redesign", projectStatus: "measured", startDate: "2022-01", endDate: "2022-09", ...fact() }).run();
  db.insert(schema.projects).values({ id: projDesign, userId, experienceId: null, name: "Mobile wallet concept", projectStatus: "design", contextDomain: "Fintech", startDate: "2023-02", endDate: "2023-06", ...fact() }).run();
  const ev = (v: Partial<typeof schema.evidence.$inferInsert> & { claim: string }) => {
    const id = newId();
    db.insert(schema.evidence).values({ id, userId, ...fact(), ...v }).run();
    recordEvidenceRevision(userId, db.select().from(schema.evidence).where(eq(schema.evidence.id, id)).get()!);
    return id;
  };
  const evRoadmap = ev({ parentType: "experience", parentId: exCurrent, claim: "Led the payments platform roadmap across 3 squads.", contribution: "individual", kind: "responsibility" });
  const evCheckout = ev({ parentType: "project", parentId: projMeasured, claim: "Reduced checkout abandonment by 18% through a redesigned payment flow.", metricName: "abandonment reduction", metricValue: "18", metricUnit: "%", contribution: "team", outcomeStage: "measured" });
  const evSql = ev({ parentType: "experience", parentId: exOld, claim: "Built SQL dashboards used by finance and operations teams.", contribution: "individual", skillNames: ["SQL"] });
  const evWallet = ev({ parentType: "project", parentId: projDesign, claim: "Designed wallet onboarding prototypes and ran usability tests with customers.", contribution: "individual", outcomeStage: "design" });
  for (const [name, category] of [["SQL", "technical"], ["Product strategy", "product"], ["Figma", "tool"]] as const) db.insert(schema.skills).values({ id: newId(), userId, name, category, ...fact() }).run();
  db.insert(schema.education).values({ id: newId(), userId, institution: "University of Leeds", degree: "MSc", field: "Computer Science", startDate: "2016-09", endDate: "2017-09", grade: "Distinction", ...fact() }).run();
  db.insert(schema.certifications).values({ id: newId(), userId, name: "Certified Scrum Product Owner", issuer: "Scrum Alliance", issuedDate: "2020-05", ...fact() }).run();
  // A draft (unapproved) fact that must never be used.
  db.insert(schema.evidence).values({ id: newId(), userId, parentType: "experience", parentId: exCurrent, claim: "Unapproved claim that tripled revenue.", status: "draft", source: "manual", createdAt: nowIso(), updatedAt: nowIso() }).run();
  return { exCurrent, exOld, projMeasured, projDesign, evRoadmap, evCheckout, evSql, evWallet };
}

export function seedJob(userId: string, opts: { countryCode?: string | null; confirmed?: boolean; evSql?: string; evRoadmap?: string } = {}) {
  const db = getDb();
  const jobId = newId();
  const jdId = newId();
  const now = nowIso();
  db.insert(schema.jobs).values({ id: jobId, userId, title: "Lead Product Manager", companyName: "Globex", locationText: "Somewhere", locationConfirmed: opts.confirmed ?? true, countryCode: opts.countryCode ?? null, createdAt: now, updatedAt: now }).run();
  const raw = "We need SQL skills, payments domain experience and roadmap ownership.";
  db.insert(schema.jdVersions).values({ id: jdId, userId, jobId, version: 1, rawText: raw, contentHash: newId(), createdAt: now }).run();
  db.update(schema.jobs).set({ currentJdVersionId: jdId }).where(eq(schema.jobs.id, jobId)).run();
  const req = (term: string, category: string, mandatoryState: "mandatory" | "preferred") => {
    const id = newId();
    db.insert(schema.requirements).values({ id, userId, jobId, jdVersionId: jdId, term, normalizedTerm: term.toLowerCase(), category, mandatoryState, dedupKey: term.toLowerCase(), createdAt: now, updatedAt: now }).run();
    return id;
  };
  const rSql = req("SQL", "skill", "mandatory");
  const rPayments = req("payments", "domain", "mandatory");
  const rKubernetes = req("Kubernetes", "tool", "preferred");
  const analysisId = newId();
  db.insert(schema.analysisVersions).values({ id: analysisId, userId, jobId, jdVersionId: jdId, version: 1, createdAt: now }).run();
  if (opts.evSql) db.insert(schema.matches).values({ id: newId(), userId, analysisVersionId: analysisId, requirementId: rSql, state: "supported", evidenceIds: [opts.evSql] }).run();
  if (opts.evRoadmap) db.insert(schema.matches).values({ id: newId(), userId, analysisVersionId: analysisId, requirementId: rPayments, state: "supported", evidenceIds: [opts.evRoadmap] }).run();
  return { jobId, rSql, rPayments, rKubernetes, analysisId };
}
