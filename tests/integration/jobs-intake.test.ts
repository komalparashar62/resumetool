import { describe, it, expect, beforeAll } from "vitest";
import { createTestUser, actAs, callRoute, db, schema } from "../helpers";
import { eq } from "drizzle-orm";
import { GET as listJobsRoute, POST as createJobRoute } from "@/app/api/jobs/route";
import { GET as getJobRoute, PATCH as patchJobRoute, DELETE as deleteJobRoute } from "@/app/api/jobs/[id]/route";
import { POST as extractRoute } from "@/app/api/jobs/[id]/extract/route";
import { GET as dupGet, POST as dupPost } from "@/app/api/jobs/[id]/duplicates/route";
import { PUT as locationPut } from "@/app/api/jobs/[id]/location/route";
import { POST as jdPost, GET as jdGet } from "@/app/api/jobs/[id]/jd/route";

export const JD = `Senior Product Manager
Company: Acme Analytics
Location: Berlin, Germany
Salary: €80,000 - €95,000 per year

About the role:
- Own the roadmap for our data platform

Requirements:
- 5+ years of product management experience
- Strong SQL skills
- Experience with A/B testing
- Fluent English required
- Must have the right to work in Germany (no visa sponsorship available)

Nice to have:
- Python knowledge is a plus
- Experience with Tableau`;

describe("FR-05 job intake", () => {
  let token: string;
  let userId: string;
  beforeAll(() => {
    const u = createTestUser("Intake");
    token = u.token;
    userId = u.user.id;
  });

  it("creates a job from pasted text with an immutable v1 JD snapshot and a tracker record", async () => {
    actAs(token);
    const r = await callRoute(createJobRoute as any, { body: { text: JD } });
    expect(r.status).toBe(200);
    const { job, jdVersion, duplicates } = r.data;
    expect(job.status).toBe("saved");
    expect(job.source).toBe("paste");
    expect(jdVersion.version).toBe(1);
    expect(jdVersion.rawText).toBe(JD);
    expect(jdVersion.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(jdVersion.retrievedAt).toBeTruthy();
    expect(job.currentJdVersionId).toBe(jdVersion.id);
    expect(job.title).toBe("Senior Product Manager"); // provisional, from the first line
    expect(duplicates).toEqual([]);
    const apps = db().select().from(schema.applications).where(eq(schema.applications.jobId, job.id)).all();
    expect(apps).toHaveLength(1);
    const list = await callRoute(listJobsRoute as any, { url: "/api/jobs" });
    expect(list.data.jobs.map((j: any) => j.id)).toContain(job.id);
    expect(list.data.jobs.find((j: any) => j.id === job.id).analysis).toBeNull();
  });

  it("validates input: text or URL required, too-short text rejected, malformed URL rejected", async () => {
    actAs(token);
    expect((await callRoute(createJobRoute as any, { body: {} })).status).toBe(400);
    expect((await callRoute(createJobRoute as any, { body: { text: "PM role" } })).status).toBe(400);
    expect((await callRoute(createJobRoute as any, { body: { url: "not a url" } })).status).toBe(400);
  });

  it("rejects blocked/private URLs with a paste-the-text message (never bypassed)", async () => {
    actAs(token);
    for (const url of ["http://127.0.0.1/jobs/1", "http://localhost:3000/careers", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd"]) {
      const r = await callRoute(createJobRoute as any, { body: { url } });
      expect(r.status, url).toBe(r.data.error.code === "bad_request" ? 400 : 422);
      if (r.status === 422) {
        expect(r.data.error.code).toBe("url_extraction_failed");
        expect(r.data.error.message).toMatch(/paste the job description text/i);
      }
    }
    const r = await callRoute(createJobRoute as any, { body: { url: "http://10.0.0.5/job" } });
    expect(r.status).toBe(422);
    expect(r.data.error.code).toBe("url_extraction_failed");
    expect(r.data.error.details.cause).toBe("blocked_url");
    // The user can paste the text together with the URL; the URL is preserved as the source.
    const ok = await callRoute(createJobRoute as any, { body: { url: "https://jobs.example.com/roles/77?utm_source=li", text: JD.replace("Senior", "Lead") } });
    expect(ok.status).toBe(200);
    expect(ok.data.job.sourceUrl).toBe("https://jobs.example.com/roles/77?utm_source=li");
    expect(ok.data.job.canonicalUrl).toBe("https://jobs.example.com/roles/77");
  });

  it("detects duplicates by content, URL and company/title/location without merging", async () => {
    actAs(token);
    const a = await callRoute(createJobRoute as any, { body: { text: JD + "\n\nApply today.", title: "Staff PM", company: "Zeta GmbH", location: "Munich" } });
    const b = await callRoute(createJobRoute as any, { body: { text: JD + "\n\nApply today." } });
    expect(b.data.duplicates.map((d: any) => d.jobId)).toContain(a.data.job.id);
    expect(b.data.duplicates.find((d: any) => d.jobId === a.data.job.id).reasons).toContain("same_content");
    const c = await callRoute(createJobRoute as any, { body: { text: "Completely different posting text about a staff PM role in Munich with SQL.", title: "staff pm", company: "ZETA", location: "Munich" } });
    expect(c.data.duplicates.find((d: any) => d.jobId === a.data.job.id).reasons).toEqual(["same_company_title_location"]);
    const d = await callRoute(createJobRoute as any, { body: { url: "https://JOBS.example.com/roles/77/", text: "Another description of the same posting, pasted from the URL page, long enough." } });
    expect(d.data.duplicates[0].reasons).toContain("same_url");
    // Nothing merged automatically: all jobs remain active.
    for (const j of [a, b, c, d]) expect(db().select().from(schema.jobs).where(eq(schema.jobs.id, j.data.job.id)).get()!.archivedAt).toBeNull();

    // Keep as distinct: the pair is no longer flagged.
    const keep = await callRoute(dupPost as any, { params: { id: c.data.job.id }, body: { action: "keep", targetJobId: a.data.job.id } });
    expect(keep.status).toBe(200);
    expect(keep.data.job.duplicateDecision).toBe("retained_distinct");
    const after = await callRoute(dupGet as any, { params: { id: c.data.job.id } });
    expect(after.data.duplicates.map((x: any) => x.jobId)).not.toContain(a.data.job.id);

    // Merge: new job archived, its different JD added as a new version of the existing job; nothing deleted.
    const merge = await callRoute(dupPost as any, { params: { id: d.data.job.id }, body: { action: "merge", targetJobId: d.data.duplicates[0].jobId } });
    expect(merge.status).toBe(200);
    expect(merge.data.job.duplicateDecision).toBe("merged");
    expect(merge.data.job.archivedAt).toBeTruthy();
    expect(merge.data.addedJdVersion.version).toBe(2);
    const versions = await callRoute(jdGet as any, { params: { id: merge.data.targetJobId } });
    expect(versions.data.versions.map((v: any) => v.version)).toEqual([1, 2]);
    expect(db().select().from(schema.jobs).where(eq(schema.jobs.id, d.data.job.id)).get()).toBeTruthy();
    const listed = await callRoute(listJobsRoute as any, { url: "/api/jobs" });
    expect(listed.data.jobs.map((j: any) => j.id)).not.toContain(d.data.job.id);
    const withArchived = await callRoute(listJobsRoute as any, { url: "/api/jobs?archived=1" });
    expect(withArchived.data.jobs.map((j: any) => j.id)).toContain(d.data.job.id);
  });

  it("multi-location jobs require explicit location confirmation before country-specific export", async () => {
    actAs(token);
    const text = `Product Analyst\nCompany: Gamma\nLocations: London; Berlin; Remote (EU)\n\nRequirements:\n- Strong SQL skills\n- 3+ years of analytics experience`;
    const r = await callRoute(createJobRoute as any, { body: { text } });
    const id = r.data.job.id;
    const ex = await callRoute(extractRoute as any, { params: { id } });
    expect(ex.status).toBe(200);
    const ws = await callRoute(getJobRoute as any, { params: { id } });
    expect(ws.data.job.locations).toEqual(["London", "Berlin", "Remote (EU)"]);
    expect(ws.data.job.locationConfirmed).toBe(false);
    expect(ws.data.job.countryCode).toBeNull();
    expect(ws.data.job.metadata.countryCodeSuggestion).toBeNull();
    expect(ws.data.job.metadata.ambiguities.join(" ")).toMatch(/Several locations/);
    expect((await callRoute(locationPut as any, { params: { id }, body: { locationText: "London", countryCode: "XX" } })).status).toBe(400);
    const conf = await callRoute(locationPut as any, { params: { id }, body: { locationText: "London", countryCode: "UK" } });
    expect(conf.status).toBe(200);
    expect(conf.data.job).toMatchObject({ locationConfirmed: true, countryCode: "UK", locationText: "London" });
    // Re-extraction does not undo the user's confirmation.
    await callRoute(extractRoute as any, { params: { id } });
    const ws2 = await callRoute(getJobRoute as any, { params: { id } });
    expect(ws2.data.job).toMatchObject({ locationConfirmed: true, countryCode: "UK", locationText: "London" });
  });

  it("a single clear location only suggests a country; confirmation is still required", async () => {
    actAs(token);
    const r = await callRoute(createJobRoute as any, { body: { text: JD.replace("Senior Product Manager", "Principal Product Manager") } });
    await callRoute(extractRoute as any, { params: { id: r.data.job.id } });
    const ws = await callRoute(getJobRoute as any, { params: { id: r.data.job.id } });
    expect(ws.data.job.companyName).toBe("Acme Analytics");
    expect(ws.data.job.locationText).toBe("Berlin, Germany");
    expect(ws.data.job.metadata.countryCodeSuggestion).toBe("DE");
    expect(ws.data.job.locationConfirmed).toBe(false);
    expect(ws.data.job.countryCode).toBeNull();
    expect(ws.data.job.metadata.compensation).toBe("€80,000 - €95,000 per year");
    expect(ws.data.job.metadata.deadline).toBeNull(); // not stated → null
  });

  it("user overrides are not overwritten by extraction; metadata edit/archive/delete work", async () => {
    actAs(token);
    const r = await callRoute(createJobRoute as any, { body: { text: JD.replace("Senior Product Manager", "Group PM"), title: "My custom title", company: "Override Co" } });
    const id = r.data.job.id;
    await callRoute(extractRoute as any, { params: { id } });
    let ws = await callRoute(getJobRoute as any, { params: { id } });
    expect(ws.data.job.title).toBe("My custom title");
    expect(ws.data.job.companyName).toBe("Override Co");
    const p = await callRoute(patchJobRoute as any, { params: { id }, method: "PATCH", body: { title: "Edited", archived: true } });
    expect(p.status).toBe(200);
    expect(p.data.job.title).toBe("Edited");
    expect(p.data.job.archivedAt).toBeTruthy();
    expect((await callRoute(patchJobRoute as any, { params: { id }, method: "PATCH", body: { title: "" } })).status).toBe(400);
    const del = await callRoute(deleteJobRoute as any, { params: { id }, method: "DELETE" });
    expect(del.status).toBe(200);
    ws = await callRoute(getJobRoute as any, { params: { id } });
    expect(ws.status).toBe(404);
  });

  it("adding a JD version is immutable; identical text is refused", async () => {
    actAs(token);
    const r = await callRoute(createJobRoute as any, { body: { text: JD.replace("Senior", "Associate") } });
    const id = r.data.job.id;
    const same = await callRoute(jdPost as any, { params: { id }, body: { text: JD.replace("Senior", "Associate") } });
    expect(same.status).toBe(409);
    const v2 = await callRoute(jdPost as any, { params: { id }, body: { text: JD.replace("Senior", "Associate") + "\n- Experience with Looker" } });
    expect(v2.status).toBe(200);
    expect(v2.data.jdVersion.version).toBe(2);
    const versions = await callRoute(jdGet as any, { params: { id } });
    expect(versions.data.versions[0].rawText).toBe(JD.replace("Senior", "Associate"));
  });

  it("another user cannot see or change the job (404)", async () => {
    actAs(token);
    const r = await callRoute(createJobRoute as any, { body: { text: JD.replace("Senior", "Head of") } });
    const other = createTestUser("Other");
    actAs(other.token);
    const id = r.data.job.id;
    expect((await callRoute(getJobRoute as any, { params: { id } })).status).toBe(404);
    expect((await callRoute(patchJobRoute as any, { params: { id }, method: "PATCH", body: { title: "x" } })).status).toBe(404);
    expect((await callRoute(deleteJobRoute as any, { params: { id }, method: "DELETE" })).status).toBe(404);
    expect((await callRoute(extractRoute as any, { params: { id } })).status).toBe(404);
    expect((await callRoute(dupGet as any, { params: { id } })).status).toBe(404);
    expect((await callRoute(jdPost as any, { params: { id }, body: { text: JD + " more text" } })).status).toBe(404);
    expect((await callRoute(locationPut as any, { params: { id }, body: { locationText: "x", countryCode: null } })).status).toBe(404);
    const list = await callRoute(listJobsRoute as any, { url: "/api/jobs" });
    expect(list.data.jobs).toEqual([]);
    expect(userId).toBeTruthy();
    actAs(null);
    expect((await callRoute(getJobRoute as any, { params: { id } })).status).toBe(401);
  });
});
