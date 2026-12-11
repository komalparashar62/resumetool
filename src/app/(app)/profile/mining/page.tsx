import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { MiningPanel } from "@/components/profile/MiningPanel";

export const metadata = { title: "Experience mining — CareerOS" };

/** /profile/mining?requirementId=… | ?projectId=… | ?experienceId=… */
export default async function MiningPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null);
  const requirementId = one("requirementId");
  const projectId = one("projectId");
  const experienceId = one("experienceId");
  const target = requirementId
    ? { targetType: "requirement" as const, targetId: requirementId }
    : projectId
      ? { targetType: "project" as const, targetId: projectId }
      : experienceId
        ? { targetType: "experience" as const, targetId: experienceId }
        : null;
  return (
    <div>
      <PageHeader
        title="Experience mining"
        description="Answer focused questions to turn real experience into evidence. Suggestions never add numbers or launches you did not state, and nothing is used until you approve it."
      />
      <MiningPanel key={target ? `${target.targetType}:${target.targetId}` : "none"} initialTarget={target} />
    </div>
  );
}
