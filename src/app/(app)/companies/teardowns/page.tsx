import { requireUser } from "@/lib/auth";
import { ButtonLink, PageHeader } from "@/components/ui";
import { TeardownList } from "@/components/teardown/TeardownList";

export default async function TeardownsPage({ searchParams }: { searchParams: Promise<{ jobId?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  return (
    <div>
      <PageHeader title="Product teardowns" description="Structured product analysis for a target employer, separating sourced observations from hypotheses." actions={<ButtonLink href="/companies">Company Intelligence</ButtonLink>} />
      <TeardownList initialJobId={typeof sp.jobId === "string" ? sp.jobId : null} />
    </div>
  );
}
