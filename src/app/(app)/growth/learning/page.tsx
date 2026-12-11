import { requireUser } from "@/lib/auth";
import { LearningPlan } from "@/components/growth/LearningPlan";

export default async function Page() {
  await requireUser();
  return <LearningPlan />;
}
