import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { schema } from "@/lib/db";
import { findOwned } from "@/lib/services/ownership";
import { listApprovedEvidenceOptions } from "@/lib/services/outreach/jobContext";
import { JobOutreach } from "@/components/outreach/OutreachViews";

export default async function JobOutreachPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!findOwned(schema.jobs, id, user.id)) notFound();
  return <JobOutreach jobId={id} evidence={listApprovedEvidenceOptions(user.id)} aiConfigured={getAIStatus(user.id).configured} />;
}
