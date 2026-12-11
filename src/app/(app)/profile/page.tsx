import { requireUser } from "@/lib/auth";
import { ProfileWorkspace } from "@/components/profile/ProfileWorkspace";
import { PROFILE_TABS, type ProfileTab } from "@/components/profile/fields";

export const metadata = { title: "Career Profile — CareerOS" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireUser();
  const sp = await searchParams;
  const raw = typeof sp.tab === "string" ? sp.tab : "overview";
  const tab: ProfileTab = (PROFILE_TABS as readonly string[]).includes(raw) ? (raw as ProfileTab) : "overview";
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null);
  const requirementId = one("requirementId");
  const projectId = one("projectId");
  const experienceId = one("experienceId");
  const miningTarget = requirementId
    ? { targetType: "requirement" as const, targetId: requirementId }
    : projectId
      ? { targetType: "project" as const, targetId: projectId }
      : experienceId
        ? { targetType: "experience" as const, targetId: experienceId }
        : null;
  return <ProfileWorkspace key={tab} initialTab={tab} miningTarget={miningTarget} />;
}
