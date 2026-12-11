"use client";
import { useState } from "react";
import Link from "next/link";
import { api, errorMessage } from "@/lib/client/api";
import { Badge, Button, ButtonLink, EmptyState, formatDate, toast, Dialog } from "@/components/ui";
import { saveDiscoveredToJobs } from "./saveToJobs";
import type { DiscoveredJob } from "./types";

const STATUS: Record<string, { label: string; tone: "green" | "red" | "amber" | "neutral" | "violet"; help: string }> = {
  active: { label: "Active", tone: "green", help: "Listed on the employer's live board, or the link was verified reachable with no closed markers." },
  expired: { label: "Expired", tone: "red", help: "The page was removed (404/410) or says the posting is closed." },
  inaccessible: { label: "Inaccessible", tone: "amber", help: "Sign-in or blocked; open the link yourself." },
  unknown: { label: "Not verified", tone: "neutral", help: "Not yet checked on the employer site." },
  snippet_unverified: { label: "Search result — not a confirmed vacancy", tone: "violet", help: "A web search snippet. It may be outdated or not a job posting at all." },
};
const SOURCE_LABEL: Record<string, string> = { adzuna: "Adzuna", greenhouse: "Greenhouse", lever: "Lever", ashby: "Ashby", web_search: "Web search", manual: "Added manually" };

export function PostingStatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { label: status, tone: "neutral" as const, help: "" };
  return (
    <Badge tone={s.tone} title={s.help}>
      {s.label}
    </Badge>
  );
}

function salary(j: DiscoveredJob) {
  if (j.salaryMin === null && j.salaryMax === null) return null;
  const fmt = (n: number) => n.toLocaleString();
  const range = j.salaryMin !== null && j.salaryMax !== null && j.salaryMin !== j.salaryMax ? `${fmt(j.salaryMin)}–${fmt(j.salaryMax)}` : fmt((j.salaryMin ?? j.salaryMax)!);
  return `${j.currency ?? "currency unknown"} ${range}`;
}

export function ResultsList({ jobs, onChanged, emptyText }: { jobs: DiscoveredJob[]; onChanged: () => void; emptyText?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{ job: DiscoveredJob; message: string } | null>(null);
  const [details, setDetails] = useState<DiscoveredJob | null>(null);

  const act = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    try {
      await fn();
      onChanged();
    } finally {
      setBusy(null);
    }
  };

  if (!jobs.length) return <EmptyState title="No results here yet" description={emptyText ?? "Run a search, run a saved search, or add a link manually."} />;

  return (
    <>
      <ul className="flex flex-col gap-2">
        {jobs.map((j) => (
          <li key={j.id} className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  {j.isNew && <Badge tone="blue">New</Badge>}
                  {j.isFixture && <Badge tone="red">TEST FIXTURE</Badge>}
                  <h3 className="text-sm font-semibold text-slate-900">{j.title}</h3>
                </div>
                <p className="text-sm text-slate-700">
                  {j.company ?? <span className="text-slate-500">Employer unknown</span>} · {j.location ?? <span className="text-slate-500">Location unknown</span>}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <PostingStatusBadge status={j.postingStatus} />
                  <Badge>{SOURCE_LABEL[j.source] ?? j.source}</Badge>
                  <Badge>Work model: {j.remoteType && j.remoteType !== "unknown" ? j.remoteType : "unknown"}</Badge>
                  {j.seniority && <Badge>Seniority: {j.seniority}</Badge>}
                  <Badge tone={j.sponsorship === "yes" ? "green" : j.sponsorship === "no" ? "red" : "neutral"}>Sponsorship: {j.sponsorship === "yes" ? "stated available" : j.sponsorship === "no" ? "stated not available" : "not stated"}</Badge>
                  {salary(j) && <Badge>{salary(j)}</Badge>}
                </div>
                {j.snippet && <p className="mt-1 line-clamp-2 text-sm text-slate-600">{j.snippet}</p>}
                <p className="mt-1 text-xs text-slate-500">
                  Posted {j.postedAt ? formatDate(j.postedAt) : "date unknown"} · Discovered {formatDate(j.discoveredAt)} · Last checked {j.lastCheckedAt ? formatDate(j.lastCheckedAt, true) : "never"}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {j.sourceUrl ? (
                  <a href={j.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50">
                    Open original<span className="sr-only"> (opens in new tab)</span>
                  </a>
                ) : (
                  <Badge>No link (pasted)</Badge>
                )}
                {(j.description || j.snippet) && <Button onClick={() => setDetails(j)}>Details</Button>}
                {j.sourceUrl && (
                  <Button
                    loading={busy === `check-${j.id}`}
                    onClick={() =>
                      act(`check-${j.id}`, async () => {
                        try {
                          const r = await api<{ check: { status: string; reason: string } }>(`/api/discover/${j.id}/check`, { method: "POST" });
                          toast(`${STATUS[r.check.status]?.label ?? r.check.status}: ${r.check.reason}`, r.check.status === "active" ? "green" : "neutral");
                        } catch (e) {
                          toast(errorMessage(e), "red");
                        }
                      })
                    }
                  >
                    Check posting
                  </Button>
                )}
                {j.savedJobId ? (
                  <ButtonLink href={`/jobs/${j.savedJobId}`} variant="secondary">
                    Saved — open job
                  </ButtonLink>
                ) : (
                  <Button
                    variant="primary"
                    loading={busy === `save-${j.id}`}
                    onClick={() =>
                      act(`save-${j.id}`, async () => {
                        try {
                          await saveDiscoveredToJobs(j);
                          toast("Saved to Job Intelligence");
                        } catch (e) {
                          setSaveError({ job: j, message: errorMessage(e) });
                        }
                      })
                    }
                  >
                    Save to jobs
                  </Button>
                )}
                <Button
                  variant="ghost"
                  loading={busy === `dismiss-${j.id}`}
                  onClick={() =>
                    act(`dismiss-${j.id}`, async () => {
                      try {
                        await api(`/api/discover/${j.id}`, { method: "PATCH", body: { dismissed: !j.dismissed } });
                      } catch (e) {
                        toast(errorMessage(e), "red");
                      }
                    })
                  }
                >
                  {j.dismissed ? "Restore" : "Dismiss"}
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Dialog open={!!saveError} onClose={() => setSaveError(null)} title="Could not save automatically" footer={<Button onClick={() => setSaveError(null)}>Close</Button>}>
        <p className="text-sm text-slate-700">{saveError?.message}</p>
        <p className="mt-2 text-sm text-slate-700">
          Manual path: open the original posting, copy the full description and paste it in{" "}
          <Link className="underline" href="/jobs/new">
            Job Intelligence → Add job
          </Link>
          .
        </p>
      </Dialog>
      <Dialog open={!!details} onClose={() => setDetails(null)} title={details?.title ?? "Details"} wide footer={<Button onClick={() => setDetails(null)}>Close</Button>}>
        {details?.postingStatus === "snippet_unverified" && <p className="mb-2 text-sm font-medium text-violet-800">Search result — not a confirmed vacancy. Only the search snippet is stored.</p>}
        <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800">{details?.description ?? details?.snippet}</pre>
      </Dialog>
    </>
  );
}
