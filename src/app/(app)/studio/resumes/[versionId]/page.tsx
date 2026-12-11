import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { findOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { BaseResumeView } from "@/components/resume/BaseResumeView";

export default async function BaseResumePage({ params }: { params: Promise<{ versionId: string }> }) {
  const user = await requireUser();
  const { versionId } = await params;
  const v = findOwned(schema.resumeVersions, versionId, user.id);
  if (!v) notFound();
  if (v.jobId) redirect(`/jobs/${v.jobId}/resume?v=${v.id}`);
  return (
    <div>
      <PageHeader title={v.name} description="Base resume (not tied to a job). Edits, regenerations and locale changes create new versions." />
      <BaseResumeView versionId={v.id} />
    </div>
  );
}
