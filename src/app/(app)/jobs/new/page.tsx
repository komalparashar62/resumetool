import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { PageHeader } from "@/components/ui";
import { NewJobForm } from "@/components/jobs/NewJobForm";

export default async function NewJobPage() {
  const user = await requireUser();
  const ai = getAIStatus(user.id);
  return (
    <div className="max-w-4xl">
      <PageHeader title="Add job" description="Save a job description, then extract requirements, match them against your approved evidence and check eligibility." />
      <NewJobForm aiConfigured={ai.configured} isFixture={ai.isFixture} />
    </div>
  );
}
