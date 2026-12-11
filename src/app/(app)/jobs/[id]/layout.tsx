import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { findOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { JobStatusBadge } from "@/components/ui";
import { JobTabs } from "./JobTabs";

/** Saved-job workspace: header + tabs (Overview, JD Analysis, Resume, Company, Interview Prep, Application, Outreach). */
export default async function JobLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const job = findOwned(schema.jobs, id, user.id);
  if (!job) notFound();
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold text-slate-900">{job.title}</h1>
        <JobStatusBadge status={job.status} />
      </div>
      <p className="mb-3 text-sm text-slate-600">
        {job.companyName ?? "Company unknown"} · {job.locationText ?? "Location not stated"}
        {!job.locationConfirmed && job.locationText ? " (location not yet confirmed)" : ""}
      </p>
      <JobTabs jobId={job.id} />
      {children}
    </div>
  );
}
