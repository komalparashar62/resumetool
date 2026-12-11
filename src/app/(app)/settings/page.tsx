import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SettingsClient } from "@/components/settings/SettingsClient";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const { tab } = await searchParams;
  return (
    <>
      <PageHeader title="Settings" description="Providers, AI limits, scoring, locale rules, documents, integrations and privacy." />
      <SettingsClient initialTab={tab ?? "providers"} email={user.email} />
    </>
  );
}
