import { requireUser } from "@/lib/auth";
import { ButtonLink, PageHeader } from "@/components/ui";
import { PlansList } from "@/components/interview/PlansList";

export default async function InterviewPlansPage() {
  await requireUser();
  return (
    <div>
      <PageHeader title="Preparation plans" description="Interview preparation for each job: next interview date, checklist completion and whether inputs changed." actions={<ButtonLink href="/interviews">Interview Studio</ButtonLink>} />
      <PlansList />
    </div>
  );
}
