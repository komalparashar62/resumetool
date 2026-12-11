import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { seedAnalysis, seedJob, seedResumeExport } from "./tracker-seed";
import { GET as pipelineGET, POST as attemptPOST } from "@/app/api/applications/route";
import { GET as dupGET } from "@/app/api/applications/duplicates/route";
import { GET as appGET, PATCH as appPATCH } from "@/app/api/applications/[id]/route";
import { POST as appliedPOST } from "@/app/api/applications/[id]/applied/route";
import { GET as workspaceGET } from "@/app/api/jobs/[id]/application/route";
import { GET as eventsGET, POST as eventsPOST } from "@/app/api/jobs/[id]/application/events/route";
import { POST as statusPOST } from "@/app/api/jobs/[id]/status/route";
import { GET as ivList, POST as ivPOST } from "@/app/api/interviews/route";
import { GET as ivGET, PATCH as ivPATCH, DELETE as ivDELETE } from "@/app/api/interviews/[id]/route";
import { GET as icsGET } from "@/app/api/interviews/[id]/ics/route";
import { GET as dueGET } from "@/app/api/interviews/due/route";
import { GET as contactsGET, POST as contactsPOST } from "@/app/api/contacts/route";
import { GET as contactGET, PATCH as contactPATCH, DELETE as contactDELETE } from "@/app/api/contacts/[id]/route";
import { getDueItems } from "@/lib/services/tracker";
import { newId, nowIso } from "@/lib/util";

let me: ReturnType<typeof createTestUser>;
let other: ReturnType<typeof createTestUser>;

beforeEach(() => {
  me = createTestUser("Owner");
  other = createTestUser("Other");
  actAs(me.token);
});

async function workspace(jobId: string) {
  const r = await callRoute(workspaceGET as any, { params: { id: jobId } });
  expect(r.status).toBe(200);
  return r.data;
}

describe("applications & mark applied (FR-16/FR-17)", () => {
  it("creates the primary application lazily and lists the pipeline", async () => {
    const { jobId } = seedJob(me.user.id);
    const ws = await workspace(jobId);
    expect(ws.applications).toHaveLength(1);
    expect(ws.applications[0]).toMatchObject({ isPrimary: true, attemptNo: 1, status: "saved" });
    const p = await callRoute(pipelineGET as any);
    expect(p.data.rows.find((r: any) => r.jobId === jobId)).toMatchObject({ applicationId: ws.applications[0].id, attempts: 1 });
  });

  it("marks applied with an export snapshot; resume version becomes submitted and stays linked after later edits", async () => {
    const { jobId, jdVersionId } = seedJob(me.user.id, { status: "ready" });
    const analysisId = seedAnalysis(me.user.id, jobId, jdVersionId);
    const { exportId, resumeVersionId } = seedResumeExport(me.user.id, jobId);
    const ws = await workspace(jobId);
    expect(ws.exports.map((e: any) => e.id)).toContain(exportId);
    const appId = ws.applications[0].id;

    // "applied" via plain status change requires explicit confirmation
    const blocked = await callRoute(statusPOST as any, { params: { id: jobId }, body: { status: "applied" } });
    expect(blocked.status).toBe(400);
    expect(blocked.data.error.code).toBe("confirmation_required");

    // validation: date or "unknown" is required
    const bad = await callRoute(appliedPOST as any, { params: { id: appId }, body: { channel: "linkedin" } });
    expect(bad.status).toBe(400);

    const r = await callRoute(appliedPOST as any, { params: { id: appId }, body: { channel: "company_site", appliedAtLocal: "2026-02-03T09:30", timezone: "Europe/Berlin", exportId } });
    expect(r.status).toBe(200);
    const app = r.data.application;
    expect(app.status).toBe("applied");
    expect(app.appliedAt).toBe("2026-02-03T08:30:00.000Z");
    expect(app.submittedExportId).toBe(exportId);
    expect(app.submittedResumeVersionId).toBe(resumeVersionId);
    expect(app.submittedExport.downloadUrl).toBe(`/api/exports/${exportId}/download`);
    expect(app.jdVersionId).toBe(jdVersionId);
    expect(app.analysisVersionId).toBe(analysisId);
    expect(app.fitSnapshot).toMatchObject({ fitScore: 72, recommendation: "apply", eligibilitySummary: { meets: 1 } });

    const rv = db().select().from(schema.resumeVersions).where(eq(schema.resumeVersions.id, resumeVersionId)).get()!;
    expect(rv.status).toBe("submitted");
    const job = db().select().from(schema.jobs).where(eq(schema.jobs.id, jobId)).get()!;
    expect(job.status).toBe("applied");
    const appliedEv = db().select().from(schema.applicationEvents).where(eq(schema.applicationEvents.applicationId, appId)).all().find((e) => e.type === "applied")!;
    expect(appliedEv).toMatchObject({ timezone: "Europe/Berlin", occurredAt: "2026-02-03T08:30:00.000Z" });

    // Later edits: a new resume version for the job and a new analysis do not change the snapshot.
    seedResumeExport(me.user.id, jobId, "PM resume v2");
    db().update(schema.analysisVersions).set({ fitScore: 10 }).where(eq(schema.analysisVersions.id, analysisId)).run();
    const again = await callRoute(appGET as any, { params: { id: appId } });
    expect(again.data.application.submittedExportId).toBe(exportId);
    expect(again.data.application.submittedResumeVersionId).toBe(resumeVersionId);
    expect(again.data.application.fitSnapshot.fitScore).toBe(72);

    // Cannot mark the same attempt applied twice; the submitted snapshot is not editable via PATCH.
    const twice = await callRoute(appliedPOST as any, { params: { id: appId }, body: { channel: "email", dateUnknown: true } });
    expect(twice.status).toBe(409);
    const patch = await callRoute(appPATCH as any, { params: { id: appId }, body: { submittedExportId: null, notes: "Edited" } });
    expect(patch.status).toBe(200);
    expect(patch.data.application.submittedExportId).toBe(exportId);
  });

  it("supports 'date unknown / applied outside CareerOS' and separate attempts", async () => {
    const { jobId } = seedJob(me.user.id);
    const ws = await workspace(jobId);
    const r = await callRoute(appliedPOST as any, { params: { id: ws.applications[0].id }, body: { channel: "referral", dateUnknown: true, outsideTool: true } });
    expect(r.status).toBe(200);
    expect(r.data.application).toMatchObject({ appliedAt: null, appliedDateUnknown: true, appliedOutsideTool: true, submittedExportId: null });

    const att = await callRoute(attemptPOST as any, { body: { jobId, channel: "linkedin" } });
    expect(att.status).toBe(200);
    expect(att.data.application).toMatchObject({ attemptNo: 2, isPrimary: false, status: "saved" });
    const a2 = await callRoute(appliedPOST as any, { params: { id: att.data.application.id }, body: { channel: "linkedin", appliedAtLocal: "2026-03-01T10:00", timezone: "UTC" } });
    expect(a2.status).toBe(200);
    expect(a2.data.application.status).toBe("applied");
    const ws2 = await workspace(jobId);
    expect(ws2.applications).toHaveLength(2);
  });

  it("rejects a future applied date and an export from another job", async () => {
    const { jobId } = seedJob(me.user.id);
    const { jobId: otherJob } = seedJob(me.user.id);
    const { exportId } = seedResumeExport(me.user.id, otherJob);
    const ws = await workspace(jobId);
    const fut = await callRoute(appliedPOST as any, { params: { id: ws.applications[0].id }, body: { channel: "email", appliedAtLocal: "2099-01-01T10:00", timezone: "UTC" } });
    expect(fut.status).toBe(400);
    const wrong = await callRoute(appliedPOST as any, { params: { id: ws.applications[0].id }, body: { channel: "email", dateUnknown: true, exportId } });
    expect(wrong.status).toBe(400);
  });
});

describe("status workflow", () => {
  it("records a rejection without prior stages, then requires a reason to reopen", async () => {
    const { jobId } = seedJob(me.user.id);
    const rej = await callRoute(statusPOST as any, { params: { id: jobId }, body: { status: "rejected", occurredAtLocal: "2026-02-10T12:00", timezone: "America/New_York" } });
    expect(rej.status).toBe(200);
    expect(rej.data.job.status).toBe("rejected");
    const events = (await callRoute(eventsGET as any, { params: { id: jobId } })).data.events;
    const ev = events.find((e: any) => e.toStatus === "rejected");
    expect(ev).toMatchObject({ fromStatus: "saved", occurredAt: "2026-02-10T17:00:00.000Z", timezone: "America/New_York" });

    const noReason = await callRoute(statusPOST as any, { params: { id: jobId }, body: { status: "interviewing" } });
    expect(noReason.status).toBe(400);
    const reopened = await callRoute(statusPOST as any, { params: { id: jobId }, body: { status: "interviewing", reason: "Recruiter re-opened the role" } });
    expect(reopened.status).toBe(200);
    expect(reopened.data.job.status).toBe("interviewing");
    const ev2 = (await callRoute(eventsGET as any, { params: { id: jobId } })).data.events.find((e: any) => e.type === "reopen");
    expect(ev2).toMatchObject({ reason: "Recruiter re-opened the role", fromStatus: "rejected", toStatus: "interviewing" });
  });

  it("lets a new attempt progress after an earlier attempt was rejected (logged as a reopen of the job)", async () => {
    const { jobId } = seedJob(me.user.id);
    await callRoute(statusPOST as any, { params: { id: jobId }, body: { status: "rejected" } });
    const att = (await callRoute(attemptPOST as any, { body: { jobId } })).data.application;
    const r = await callRoute(statusPOST as any, { params: { id: jobId }, body: { status: "screening", applicationId: att.id } });
    expect(r.status).toBe(200);
    expect(r.data.application.status).toBe("screening");
    const ws = await workspace(jobId);
    expect(ws.applications.find((a: any) => a.isPrimary).status).toBe("rejected");
    expect(ws.events.find((e: any) => e.type === "reopen").reason).toMatch(/attempt #2/);
  });

  it("records an interview stage directly (manual jump) and a failed AI task does not block tracking", async () => {
    const { jobId } = seedJob(me.user.id, { analysisStatus: "failed", researchStatus: "failed" });
    db().insert(schema.aiJobs).values({ id: newId(), userId: me.user.id, jobId, workflow: "jd_extraction", status: "failed", error: "provider error", createdAt: nowIso() }).run();
    const r = await callRoute(statusPOST as any, { params: { id: jobId }, body: { status: "interviewing" } });
    expect(r.status).toBe(200);
    const ws = await workspace(jobId);
    expect(ws.job.status).toBe("interviewing");
    expect(ws.job.analysisStatus).toBe("failed");
    const note = await callRoute(eventsPOST as any, { params: { id: jobId }, body: { type: "note", text: "Called the recruiter" } });
    expect(note.status).toBe(200);
    const resp = await callRoute(eventsPOST as any, { params: { id: jobId }, body: { type: "response", text: "Invite for screen", responseKind: "screening_invite", occurredAtLocal: "2026-02-01T08:00", timezone: "Europe/London" } });
    expect(resp.data.event).toMatchObject({ type: "response", occurredAt: "2026-02-01T08:00:00.000Z", timezone: "Europe/London" });
  });

  it("edits details, follow-up date and archive; validates input", async () => {
    const { jobId } = seedJob(me.user.id);
    const appId = (await workspace(jobId)).applications[0].id;
    const r = await callRoute(appPATCH as any, { params: { id: appId }, body: { channel: "recruiter", source: "Agency X", followUpDate: "2026-01-05", archived: true } });
    expect(r.status).toBe(200);
    expect(r.data.application).toMatchObject({ channel: "recruiter", source: "Agency X", followUpDate: "2026-01-05" });
    expect(r.data.application.archivedAt).toBeTruthy();
    const bad = await callRoute(appPATCH as any, { params: { id: appId }, body: { channel: "carrier_pigeon" } });
    expect(bad.status).toBe(400);
    const p = await callRoute(pipelineGET as any);
    expect(p.data.rows.find((x: any) => x.jobId === jobId).archived).toBe(true);
  });
});

describe("interviews, .ics and due items", () => {
  it("stores interview time as UTC + IANA zone and downloads a valid .ics", async () => {
    const { jobId } = seedJob(me.user.id, { status: "applied" });
    const r = await callRoute(ivPOST as any, { body: { jobId, roundName: "Final panel", roundType: "final", scheduledLocal: "2026-07-15T09:30", timezone: "Europe/Berlin", durationMinutes: 45, location: "https://meet.example.com/abc", setStatusInterviewing: true } });
    expect(r.status).toBe(200);
    const iv = r.data.interview;
    expect(iv).toMatchObject({ scheduledAt: "2026-07-15T07:30:00.000Z", timezone: "Europe/Berlin", durationMinutes: 45, roundType: "final" });
    expect((await workspace(jobId)).job.status).toBe("interviewing");

    const ics = await callRoute(icsGET as any, { params: { id: iv.id } });
    expect(ics.status).toBe(200);
    expect(ics.headers.get("content-type")).toContain("text/calendar");
    expect(ics.headers.get("content-disposition")).toContain(".ics");
    expect(ics.data).toContain("BEGIN:VEVENT");
    expect(ics.data).toContain("DTSTART:20260715T073000Z");
    expect(ics.data).toContain("DTEND:20260715T081500Z");
    expect(ics.data).toContain(`UID:interview-${iv.id}@careeros.local`);

    const upd = await callRoute(ivPATCH as any, { params: { id: iv.id }, body: { scheduledLocal: "2026-07-15T10:00", timezone: "America/New_York", status: "scheduled", outcome: "pending" } });
    expect(upd.data.interview).toMatchObject({ scheduledAt: "2026-07-15T14:00:00.000Z", timezone: "America/New_York" });
    const bad = await callRoute(ivPATCH as any, { params: { id: iv.id }, body: { scheduledLocal: "2026-07-15T10:00", timezone: "Nowhere/Land" } });
    expect(bad.status).toBe(400);

    const list = await callRoute(ivList as any, { url: `/api/interviews?jobId=${jobId}` });
    expect(list.data.interviews).toHaveLength(1);
    const del = await callRoute(ivDELETE as any, { params: { id: iv.id } });
    expect(del.status).toBe(200);
    expect((await callRoute(ivGET as any, { params: { id: iv.id } })).status).toBe(404);
  });

  it("refuses an .ics for an unscheduled round", async () => {
    const { jobId } = seedJob(me.user.id);
    const r = await callRoute(ivPOST as any, { body: { jobId, roundName: "Take-home", roundType: "take_home" } });
    expect(r.data.interview.scheduledAt).toBeNull();
    const ics = await callRoute(icsGET as any, { params: { id: r.data.interview.id } });
    expect(ics.status).toBe(400);
  });

  it("exposes upcoming interviews and overdue / due follow-ups", async () => {
    const { jobId } = seedJob(me.user.id, { status: "applied", title: "Due job" });
    const now = new Date();
    const soon = new Date(now.getTime() + 2 * 86400_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const local = `${soon.getUTCFullYear()}-${pad(soon.getUTCMonth() + 1)}-${pad(soon.getUTCDate())}T${pad(soon.getUTCHours())}:${pad(soon.getUTCMinutes())}`;
    await callRoute(ivPOST as any, { body: { jobId, roundName: "Screen", scheduledLocal: local, timezone: "UTC" } });
    const appId = (await workspace(jobId)).applications[0].id;
    const yesterday = new Date(now.getTime() - 86400_000).toISOString().slice(0, 10);
    await callRoute(appPATCH as any, { params: { id: appId }, body: { followUpDate: yesterday } });
    const due = getDueItems(me.user.id);
    expect(due.upcomingInterviews.map((i) => i.jobTitle)).toContain("Due job");
    expect(due.upcomingInterviews[0].icsUrl).toMatch(/\/api\/interviews\/.+\/ics/);
    expect(due.overdueFollowUps.map((f) => f.applicationId)).toContain(appId);
    const tomorrow = new Date(now.getTime() + 86400_000).toISOString().slice(0, 10);
    await callRoute(appPATCH as any, { params: { id: appId }, body: { followUpDate: tomorrow } });
    const viaRoute = await callRoute(dueGET as any);
    expect(viaRoute.data.dueFollowUps.map((f: any) => f.applicationId)).toContain(appId);
    expect(viaRoute.data.overdueFollowUps).toHaveLength(0);
  });
});

describe("contacts", () => {
  it("CRUD with validation; sourced contacts need a source URL; recruiter link is cleared on delete", async () => {
    const { jobId } = seedJob(me.user.id);
    const bad = await callRoute(contactsPOST as any, { body: { name: "Jane", origin: "sourced" } });
    expect(bad.status).toBe(400);
    const badEmail = await callRoute(contactsPOST as any, { body: { name: "Jane", email: "not-an-email" } });
    expect(badEmail.status).toBe(400);
    const c = await callRoute(contactsPOST as any, { body: { name: "Jane Recruiter", role: "Talent Partner", origin: "sourced", sourceUrl: "https://example.com/team", jobId } });
    expect(c.status).toBe(200);
    const id = c.data.contact.id;
    const list = await callRoute(contactsGET as any, { url: `/api/contacts?jobId=${jobId}` });
    expect(list.data.contacts.map((x: any) => x.id)).toContain(id);
    const upd = await callRoute(contactPATCH as any, { params: { id }, body: { notes: "Met at meetup" } });
    expect(upd.data.contact.notes).toBe("Met at meetup");
    const appId = (await workspace(jobId)).applications[0].id;
    await callRoute(appPATCH as any, { params: { id: appId }, body: { recruiterContactId: id } });
    expect((await callRoute(appGET as any, { params: { id: appId } })).data.application.recruiterContact.name).toBe("Jane Recruiter");
    expect((await callRoute(contactDELETE as any, { params: { id } })).status).toBe(200);
    expect((await callRoute(appGET as any, { params: { id: appId } })).data.application.recruiterContactId).toBeNull();
    expect((await callRoute(contactGET as any, { params: { id } })).status).toBe(404);
  });
});

describe("duplicate review", () => {
  it("lists flagged and same-URL duplicates without merging or deleting anything", async () => {
    const a = seedJob(me.user.id, { canonicalUrl: "https://jobs.example.com/123", title: "Job A" });
    const b = seedJob(me.user.id, { canonicalUrl: "https://jobs.example.com/123", title: "Job B" });
    const c = seedJob(me.user.id, { title: "Job C" });
    const d = seedJob(me.user.id, { title: "Job D", duplicateOfJobId: c.jobId });
    const before = db().select().from(schema.jobs).where(eq(schema.jobs.userId, me.user.id)).all().length;
    const r = await callRoute(dupGET as any);
    expect(r.status).toBe(200);
    const url = r.data.groups.find((g: any) => g.reason === "same_canonical_url");
    expect(url.jobs.map((j: any) => j.id).sort()).toEqual([a.jobId, b.jobId].sort());
    const flagged = r.data.groups.find((g: any) => g.reason === "flagged_duplicate");
    expect(flagged.jobs.map((j: any) => j.id).sort()).toEqual([c.jobId, d.jobId].sort());
    const after = db().select().from(schema.jobs).where(eq(schema.jobs.userId, me.user.id)).all();
    expect(after.length).toBe(before);
    expect(after.find((j) => j.id === d.jobId)!.duplicateOfJobId).toBe(c.jobId);
  });
});

describe("ownership", () => {
  it("returns 404 for another user's job, application, interview and contact", async () => {
    actAs(other.token);
    const { jobId } = seedJob(other.user.id);
    const otherApp = (await workspace(jobId)).applications[0].id;
    const iv = (await callRoute(ivPOST as any, { body: { jobId, roundName: "Screen", scheduledLocal: "2026-07-01T10:00", timezone: "UTC" } })).data.interview.id;
    const ct = (await callRoute(contactsPOST as any, { body: { name: "Private Person" } })).data.contact.id;
    actAs(me.token);
    expect((await callRoute(workspaceGET as any, { params: { id: jobId } })).status).toBe(404);
    expect((await callRoute(statusPOST as any, { params: { id: jobId }, body: { status: "rejected" } })).status).toBe(404);
    expect((await callRoute(appGET as any, { params: { id: otherApp } })).status).toBe(404);
    expect((await callRoute(appliedPOST as any, { params: { id: otherApp }, body: { channel: "email", dateUnknown: true } })).status).toBe(404);
    expect((await callRoute(attemptPOST as any, { body: { jobId } })).status).toBe(404);
    expect((await callRoute(icsGET as any, { params: { id: iv } })).status).toBe(404);
    expect((await callRoute(ivPATCH as any, { params: { id: iv }, body: { notes: "x" } })).status).toBe(404);
    expect((await callRoute(ivPOST as any, { body: { jobId, roundName: "x" } })).status).toBe(404);
    expect((await callRoute(contactGET as any, { params: { id: ct } })).status).toBe(404);
    expect((await callRoute(eventsPOST as any, { params: { id: jobId }, body: { type: "note", text: "x" } })).status).toBe(404);
    const mine = await callRoute(pipelineGET as any);
    expect(mine.data.rows.find((r: any) => r.jobId === jobId)).toBeUndefined();
    actAs(null);
    expect((await callRoute(pipelineGET as any)).status).toBe(401);
  });
});
