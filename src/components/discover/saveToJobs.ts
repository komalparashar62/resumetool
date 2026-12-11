"use client";
import { api, ApiError } from "@/lib/client/api";
import type { DiscoveredJob } from "./types";

/**
 * Save a discovered result through the normal job intake flow (POST /api/jobs), then link it.
 * With a link, intake first reads the employer page; if that fails (url_extraction_failed) we fall back to the
 * stored description text. Search snippets are too short to be a job description, so we never submit them as one.
 */
export async function saveDiscoveredToJobs(d: DiscoveredJob): Promise<string> {
  const base = { title: d.title, company: d.company, location: d.location };
  const url = d.sourceUrl || null;
  const description = d.description && d.description.trim().length >= 200 ? d.description : null;
  let res: any;
  try {
    res = await api("/api/jobs", { method: "POST", body: url ? { ...base, url } : { ...base, text: description ?? d.description ?? d.snippet } });
  } catch (e) {
    if (e instanceof ApiError && e.code === "url_extraction_failed") {
      if (!description) {
        throw new ApiError("url_extraction_failed", `${e.message} CareerOS has no stored description for this result — open the original link, copy the description and use Job Intelligence → Add job.`, 422);
      }
      res = await api("/api/jobs", { method: "POST", body: { ...base, url, text: description } });
    } else throw e;
  }
  const jobId: string | undefined = res?.job?.id ?? res?.id;
  if (!jobId) throw new Error("Job intake did not return a job id.");
  await api(`/api/discover/${d.id}`, { method: "PATCH", body: { savedJobId: jobId } });
  return jobId;
}
