import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { findOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import Link from "next/link";
import { Building2, ChevronLeft, MapPin } from "lucide-react";
import { Badge, JobStatusBadge } from "@/components/ui";
import { JobTabs } from "./JobTabs";

/** Saved-job workspace: header + tabs (Overview, JD Analysis, Resume, Company, Interview Prep, Application, Outreach). */
export default async function JobLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const job = findOwned(schema.jobs, id, user.id);
  if (!job) notFound();
  return (
    <div>
      <Link href="/jobs" className="mb-3 inline-flex items-center gap-1 text-[13px] text-slate-500 hover:text-slate-900">
        <ChevronLeft size={14} aria-hidden />
        Jobs
      </Link>
      <div className="mb-1.5 flex flex-wrap items-center gap-2.5">
        <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">{job.title}</h1>
        <JobStatusBadge status={job.status} />
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <Building2 size={14} aria-hidden className="text-slate-400" />
          {job.companyName ?? "Company unknown"}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <MapPin size={14} aria-hidden className="text-slate-400" />
          {job.locationText ?? "Location not stated"}
        </span>
        {!job.locationConfirmed && job.locationText && <Badge tone="amber">Location not confirmed</Badge>}
      </div>
      <JobTabs jobId={job.id} />
      {children}
    </div>
  );
}
