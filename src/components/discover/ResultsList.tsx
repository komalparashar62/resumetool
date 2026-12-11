"use client";
import { useState } from "react";
import Link from "next/link";
import { api, errorMessage } from "@/lib/client/api";
import { Building2, Clock, ExternalLink, MapPin } from "lucide-react";
import { Avatar, Badge, Button, ButtonLink, EmptyState, formatDate, toast, Dialog } from "@/components/ui";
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

function ago(iso: string | null): string {
  if (!iso) return "Posting date unknown";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (days < 0) return `Posted ${formatDate(iso)}`;
  if (days === 0) return "Posted today";
  if (days === 1) return "Posted yesterday";
  if (days < 31) return `Posted ${days} days ago`;
  return `Posted ${formatDate(iso)}`;
}

const WORK_MODEL: Record<string, { label: string; cls: string }> = {
  remote: { label: "Remote", cls: "bg-teal-50 text-teal-800 ring-teal-200" },
  hybrid: { label: "Hybrid", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  onsite: { label: "On-site", cls: "bg-slate-50 text-slate-700 ring-slate-200" },
};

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
        {jobs.map((j) => {
          const wm = j.remoteType ? WORK_MODEL[j.remoteType] : undefined;
          return (
            <li key={j.id} className={j.dismissed ? "rounded-xl border border-slate-200 bg-slate-50 p-4 opacity-70" : "rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-[0_2px_8px_rgba(16,24,40,0.06)]"}>
              <div className="flex flex-wrap items-start gap-3">
                <Avatar name={j.company} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-[14px] font-semibold leading-snug text-slate-900">{j.title}</h3>
                    {j.isNew && <span className="rounded-full bg-emerald-500 px-1.5 py-px text-[10.5px] font-semibold text-white">New</span>}
                    {j.isFixture && <Badge tone="red">Test fixture</Badge>}
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Building2 size={13} aria-hidden className="text-slate-400" />
                      {j.company ?? <span className="text-slate-400">Employer unknown</span>}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={13} aria-hidden className="text-slate-400" />
                      {j.location ?? <span className="text-slate-400">Location unknown</span>}
                    </span>
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <Clock size={13} aria-hidden className="text-slate-400" />
                      {ago(j.postedAt)}
                    </span>
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {wm ? <span className={`inline-flex h-5 items-center rounded-md px-1.5 text-[11.5px] font-medium ring-1 ring-inset ${wm.cls}`}>{wm.label}</span> : <Badge>Work model not stated</Badge>}
                    {salary(j) && <span className="inline-flex h-5 items-center rounded-md bg-emerald-50 px-1.5 text-[11.5px] font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">{salary(j)}</span>}
                    {j.seniority && <Badge tone="violet">{j.seniority[0].toUpperCase() + j.seniority.slice(1)}</Badge>}
                    {j.sponsorship !== "unknown" && <Badge tone={j.sponsorship === "yes" ? "green" : "red"}>{j.sponsorship === "yes" ? "Sponsorship stated available" : "No sponsorship stated"}</Badge>}
                    <PostingStatusBadge status={j.postingStatus} />
                    <span className="inline-flex h-5 items-center text-[11.5px] text-slate-400">via {SOURCE_LABEL[j.source] ?? j.source}</span>
                  </div>
                  {/* Board listings start with the employer's boilerplate, so only show snippets from search-style sources. */}
                  {j.snippet && (j.source === "web_search" || j.source === "adzuna" || j.source === "manual") && <p className="mt-2 line-clamp-2 text-[13px] text-slate-600">{j.snippet}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <div className="flex items-center gap-1.5">
                    {j.sourceUrl ? (
                      <a href={j.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" title="Open the original posting" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50">
                        <ExternalLink size={14} aria-hidden />
                        Original<span className="sr-only"> posting (opens in new tab)</span>
                      </a>
                    ) : (
                      <Badge>No link (pasted)</Badge>
                    )}
                    {j.savedJobId ? (
                      <ButtonLink href={`/jobs/${j.savedJobId}`} variant="secondary">
                        Saved, open job
                      </ButtonLink>
                    ) : (
                      <Button
                        variant="primary"
                        loading={busy === `save-${j.id}`}
                        onClick={() =>
                          act(`save-${j.id}`, async () => {
                            try {
                              await saveDiscoveredToJobs(j);
                              toast("Saved to Jobs");
                            } catch (e) {
                              setSaveError({ job: j, message: errorMessage(e) });
                            }
                          })
                        }
                      >
                        Save to jobs
                      </Button>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 text-[12px]">
                    {(j.description || j.snippet) && (
                      <Button variant="ghost" className="h-7 px-1.5 text-[12px]" onClick={() => setDetails(j)}>
                        Details
                      </Button>
                    )}
                    {j.sourceUrl && (
                      <Button
                        variant="ghost"
                        className="h-7 px-1.5 text-[12px]"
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
                    <Button
                      variant="ghost"
                      className="h-7 px-1.5 text-[12px]"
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
              </div>
              <p className="mt-2 pl-[52px] text-[11.5px] text-slate-400">
                Found {formatDate(j.discoveredAt)}. Last checked {j.lastCheckedAt ? formatDate(j.lastCheckedAt, true) : "never"}.
              </p>
            </li>
          );
        })}
      </ul>
      <Dialog open={!!saveError} onClose={() => setSaveError(null)} title="Could not save automatically" footer={<Button onClick={() => setSaveError(null)}>Close</Button>}>
        <p className="text-sm text-slate-700">{saveError?.message}</p>
        <p className="mt-2 text-sm text-slate-700">
          Manual path: open the original posting, copy the full description and paste it in{" "}
          <Link className="underline" href="/jobs/new">
            Jobs → Add job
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
