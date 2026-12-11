import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { seedJob, seedEvidence } from "./studio-seed";
import { GET as listRoute, POST as manualRoute } from "@/app/api/outreach/route";
import { POST as generateRoute } from "@/app/api/outreach/generate/route";
import { GET as getRoute, DELETE as deleteRoute } from "@/app/api/outreach/[id]/route";
import { POST as revisionRoute } from "@/app/api/outreach/[id]/revisions/route";
import { POST as sentRoute } from "@/app/api/outreach/[id]/sent/route";
import { GET as exportRoute } from "@/app/api/outreach/[id]/export/route";
import { GET as contactsRoute } from "@/app/api/outreach/contacts/route";

let owner: ReturnType<typeof createTestUser>;
let other: ReturnType<typeof createTestUser>;
let jobId: string;
let approvedEv: string;
let draftEv: string;

beforeAll(() => {
  owner = createTestUser("Owner");
  other = createTestUser("Other");
  jobId = seedJob(owner.user.id);
  approvedEv = seedEvidence(owner.user.id, { claim: "Cut onboarding time from 10 to 4 days" });
  draftEv = seedEvidence(owner.user.id, { claim: "Unverified draft claim", status: "draft" });
});

describe("outreach studio (FR-18)", () => {
  let draftId: string;

  it("generates variants with the actual company/role, approved evidence only, and blank salary/work authorisation", async () => {
    actAs(owner.token);
    const r = await callRoute(generateRoute as any, { body: { jobId, type: "cover_letter", tone: "warm", recipient: { name: "Sam", role: "Recruiter" } } });
    expect(r.status).toBe(200);
    const d = r.data.draft;
    draftId = d.id;
    expect(d.variants.length).toBeGreaterThanOrEqual(2);
    for (const v of d.variants) {
      expect(v.content).toContain("Acme Robotics");
      expect(v.content).toContain("Senior Product Manager");
      expect(v.content).not.toMatch(/150,000|authorized to work/i);
      expect(v.content).not.toContain("fixture.candidate@example.com");
      expect(v.content).not.toContain("fixture-portfolio.example.com");
      for (const e of v.evidenceIds) expect(e).toBe(approvedEv);
    }
    expect(d.evidenceIds).not.toContain(draftEv);
    expect(d.content).toContain("[add salary expectation]");
    expect(d.missingInfo).toEqual(expect.arrayContaining(["[add salary expectation]", "[add work authorisation status]", "[add notice period]"]));
    expect(r.data.warnings.some((w: string) => w.includes("removed contact details"))).toBe(true);
    expect(d.model).toBe("test-fixture");
    expect(d.promptVersion).toBe("outreach_draft@1");
    expect(r.data.checks.checks.find((c: any) => c.id === "company").ok).toBe(true);
    expect(r.data.checks.checks.find((c: any) => c.id === "role").ok).toBe(true);
  });

  it("rejects draft (unapproved) evidence as input", async () => {
    actAs(owner.token);
    const r = await callRoute(generateRoute as any, { body: { jobId, type: "cover_letter", evidenceIds: [draftEv] } });
    expect(r.status).toBe(400);
  });

  it("flags the character limit for connection messages", async () => {
    actAs(owner.token);
    const r = await callRoute(generateRoute as any, { body: { jobId, type: "connection", charLimit: 40 } });
    expect(r.status).toBe(200);
    expect(r.data.checks.charLimit).toMatchObject({ limit: 40, withinLimit: false });
    expect(r.data.warnings.some((w: string) => /over the limit/.test(w))).toBe(true);
  });

  it("saves revisions with version and parentId, keeping history", async () => {
    actAs(owner.token);
    const r1 = await callRoute(revisionRoute as any, { params: { id: draftId }, body: { content: "Edited for Acme Robotics Senior Product Manager. [add salary expectation]" } });
    expect(r1.status).toBe(200);
    expect(r1.data.draft.version).toBe(2);
    expect(r1.data.draft.parentId).toBe(draftId);
    expect(r1.data.draft.missingInfo).toEqual(["[add salary expectation]"]);
    const r2 = await callRoute(revisionRoute as any, { params: { id: r1.data.draft.id }, body: { content: "Third version for Acme Robotics Senior Product Manager." } });
    expect(r2.data.draft.version).toBe(3);
    expect(r2.data.draft.parentId).toBe(draftId);
    expect(r2.data.history.map((h: any) => h.version)).toEqual([3, 2, 1]);
    const orig = await callRoute(getRoute as any, { params: { id: draftId } });
    expect(orig.data.draft.content).toContain("[add salary expectation]");
    const list = await callRoute(listRoute as any, { url: `/api/outreach?jobId=${jobId}` });
    const fam = list.data.drafts.find((f: any) => f.rootId === draftId);
    expect(fam.versions).toBe(3);
    expect(fam.latest.version).toBe(3);
  });

  it("records a manual sent event for the job's primary application", async () => {
    actAs(owner.token);
    expect((await callRoute(sentRoute as any, { params: { id: draftId }, body: { channel: "email", sentAt: "not a date" } })).status).toBe(400);
    expect((await callRoute(sentRoute as any, { params: { id: draftId }, body: { channel: "carrier_pigeon" } })).status).toBe(400);
    const r = await callRoute(sentRoute as any, { params: { id: draftId }, body: { channel: "email", sentAt: "2026-12-01T10:00:00.000Z" } });
    expect(r.status).toBe(200);
    expect(r.data.draft.status).toBe("sent");
    expect(r.data.draft.sentChannel).toBe("email");
    const ev = db().select().from(schema.applicationEvents).where(eq(schema.applicationEvents.id, r.data.eventId)).get()!;
    expect(ev.type).toBe("outreach_sent");
    expect(ev.jobId).toBe(jobId);
    expect(ev.occurredAt).toBe("2026-12-01T10:00:00.000Z");
    const app = db().select().from(schema.applications).where(eq(schema.applications.id, ev.applicationId!)).get()!;
    expect(app.isPrimary).toBe(true);
    expect((ev.payload as any).draftId).toBe(draftId);
    expect(r.data.events).toHaveLength(1);
    const again = await callRoute(sentRoute as any, { params: { id: draftId }, body: { channel: "email" } });
    expect(again.status).toBe(409);
  });

  it("exports .txt and .md downloads", async () => {
    actAs(owner.token);
    const txt = await callRoute(exportRoute as any, { params: { id: draftId }, url: "/api/outreach/x/export?format=txt" });
    expect(txt.status).toBe(200);
    expect(txt.headers.get("content-disposition")).toMatch(/attachment; filename=".*\.txt"/);
    expect(txt.data).toContain("Acme Robotics");
    const md = await callRoute(exportRoute as any, { params: { id: draftId }, url: "/api/outreach/x/export?format=md" });
    expect(md.data).toMatch(/^# Cover letter — Senior Product Manager at Acme Robotics/);
    expect(md.data).toContain("## Still to fill in");
  });

  it("creates manual drafts without AI and suggests search links (no invented people)", async () => {
    actAs(owner.token);
    const m = await callRoute(manualRoute as any, { body: { jobId, type: "follow_up", content: "Following up on the Senior Product Manager role at Acme Robotics. [add notice period]" } });
    expect(m.status).toBe(200);
    expect(m.data.draft.model).toBeNull();
    expect(m.data.draft.missingInfo).toEqual(["[add notice period]"]);
    const c = await callRoute(contactsRoute as any, { url: `/api/outreach/contacts?jobId=${jobId}` });
    expect(c.data.contacts).toEqual([]);
    expect(c.data.searchLinks.length).toBeGreaterThan(0);
    expect(c.data.searchLinks[0].url).toContain("linkedin.com/search/results/people");
    const bad = await callRoute(manualRoute as any, { body: { jobId, type: "nope", content: "x" } });
    expect(bad.status).toBe(400);
  });

  it("returns 404 to other users", async () => {
    actAs(other.token);
    expect((await callRoute(getRoute as any, { params: { id: draftId } })).status).toBe(404);
    expect((await callRoute(revisionRoute as any, { params: { id: draftId }, body: { content: "hijack" } })).status).toBe(404);
    expect((await callRoute(generateRoute as any, { body: { jobId, type: "cover_letter" } })).status).toBe(404);
    expect((await callRoute(listRoute as any, { url: `/api/outreach?jobId=${jobId}` })).status).toBe(404);
    expect((await callRoute(deleteRoute as any, { method: "DELETE", params: { id: draftId } })).status).toBe(404);
    actAs(null);
    expect((await callRoute(listRoute as any)).status).toBe(401);
  });

  it("shows provider-not-configured when no AI is available", async () => {
    actAs(owner.token);
    const prev = process.env.CAREEROS_FIXTURE_AI;
    process.env.CAREEROS_FIXTURE_AI = "0";
    try {
      const r = await callRoute(generateRoute as any, { body: { jobId, type: "cover_letter" } });
      expect(r.status).toBe(424);
      expect(r.data.error.code).toBe("provider_not_configured");
    } finally {
      process.env.CAREEROS_FIXTURE_AI = prev;
    }
  });
});
