import { requireUser } from "@/lib/auth";
import { SkillGaps } from "@/components/growth/SkillGaps";

export default async function Page() {
  await requireUser();
  return <SkillGaps />;
}
