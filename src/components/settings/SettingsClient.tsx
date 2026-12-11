"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Tabs, TabPanel } from "@/components/ui";
import { ProvidersPanel } from "./ProvidersPanel";
import { PreferencesPanel } from "./PreferencesPanel";
import { UsagePanel } from "./UsagePanel";
import { PrivacyPanel } from "./PrivacyPanel";
import { HealthPanel } from "./HealthPanel";
import { LocaleRulesEditor } from "@/components/resume/LocaleRulesEditor";
import { DocumentVault } from "@/components/vault/DocumentVault";
import { IntegrationsPanel } from "@/components/integrations/IntegrationsPanel";

const TABS = [
  { id: "providers", label: "AI & search providers" },
  { id: "preferences", label: "Limits & scoring" },
  { id: "usage", label: "Usage" },
  { id: "locales", label: "Locale rules" },
  { id: "documents", label: "Document vault" },
  { id: "integrations", label: "Integrations" },
  { id: "privacy", label: "Privacy & data" },
  { id: "health", label: "Health" },
];

export function SettingsClient({ initialTab, email }: { initialTab: string; email: string }) {
  const router = useRouter();
  const [tab, setTab] = useState(TABS.some((t) => t.id === initialTab) ? initialTab : "providers");
  const change = (id: string) => {
    setTab(id);
    router.replace(`/settings?tab=${id}`, { scroll: false });
  };
  return (
    <div className="flex flex-col gap-4">
      <Tabs tabs={TABS} active={tab} onChange={change} label="Settings sections" />
      <TabPanel id="providers" active={tab}>
        <ProvidersPanel />
      </TabPanel>
      <TabPanel id="preferences" active={tab}>
        <PreferencesPanel />
      </TabPanel>
      <TabPanel id="usage" active={tab}>
        <UsagePanel />
      </TabPanel>
      <TabPanel id="locales" active={tab}>
        <LocaleRulesEditor />
      </TabPanel>
      <TabPanel id="documents" active={tab}>
        <DocumentVault />
      </TabPanel>
      <TabPanel id="integrations" active={tab}>
        <IntegrationsPanel />
      </TabPanel>
      <TabPanel id="privacy" active={tab}>
        <PrivacyPanel email={email} />
      </TabPanel>
      <TabPanel id="health" active={tab}>
        <HealthPanel />
      </TabPanel>
    </div>
  );
}
