"use client";
import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ButtonLink, PageHeader, TabPanel, Tabs } from "@/components/ui";
import { useApi } from "@/lib/client/api";
import { OverviewPanel } from "./OverviewPanel";
import { RecordSection } from "./RecordSection";
import { ImportPanel } from "./ImportPanel";
import { ReviewPanel } from "./ReviewPanel";
import { StoriesPanel } from "./StoriesPanel";
import { PreferencesForm } from "./PreferencesForm";
import { MiningPanel, type MiningTargetRef } from "./MiningPanel";
import type { ProfileTab } from "./fields";


/** Career Profile workspace with URL-synced tabs (?tab=…). */
export function ProfileWorkspace({ initialTab, miningTarget }: { initialTab: ProfileTab; miningTarget?: MiningTargetRef | null }) {
  const router = useRouter();
  const [tab, setTab] = useState<ProfileTab>(initialTab);
  const pending = useApi<{ pending: { count: number; byType: Record<string, number> } }>("/api/profile").data;
  const by = pending?.pending?.byType ?? {};
  const change = (id: string) => {
    setTab(id as ProfileTab);
    router.replace(`/profile?tab=${id}`, { scroll: false });
  };
  const count = (n?: number) => (n ? n : undefined);
  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "experience", label: "Experience", count: count(by.experiences) },
    { id: "projects", label: "Projects", count: count(by.projects) },
    { id: "evidence", label: "Evidence", count: count(by.evidence) },
    { id: "skills", label: "Skills", count: count(by.skills) },
    { id: "education", label: "Education", count: count((by.education ?? 0) + (by.certifications ?? 0)) },
    { id: "stories", label: "Story bank", count: count(by.stories) },
    { id: "preferences", label: "Preferences" },
    { id: "import", label: "Import & review", count: count(pending?.pending?.count) },
    { id: "mining", label: "Experience mining" },
  ];
  return (
    <div>
      <PageHeader
        title="Career Profile"
        description="Your verified career facts. Only approved items are used by resumes, matching and interview prep. Tab counts show drafts awaiting approval."
        actions={<ButtonLink href="/onboarding">Guided setup</ButtonLink>}
      />
      <Tabs tabs={tabs} active={tab} onChange={change} label="Career profile sections" />
      <TabPanel id="overview" active={tab}>
        <OverviewPanel goTo={change} />
      </TabPanel>
      <TabPanel id="experience" active={tab}>
        <RecordSection type="experiences" description="Multiple and concurrent roles are supported. Use your actual title. Unknown dates can be left blank; they are excluded from total experience." />
      </TabPanel>
      <TabPanel id="projects" active={tab}>
        <RecordSection type="projects" description="Status (concept → measured) limits what can be claimed: a design-stage project cannot claim deployed or measured outcomes without separate approved evidence." />
      </TabPanel>
      <TabPanel id="evidence" active={tab}>
        <RecordSection
          type="evidence"
          description="Atomic, citable claims. Record exact metrics only when known — unconfirmed metrics stay draft. Team achievements and your individual contribution are kept distinct. Every edit creates a revision."
        />
      </TabPanel>
      <TabPanel id="skills" active={tab}>
        <RecordSection type="skills" description="Proficiency is only what you state — it is never inferred from job titles." />
      </TabPanel>
      <TabPanel id="education" active={tab}>
        <div className="flex flex-col gap-4">
          <RecordSection type="education" />
          <RecordSection type="certifications" />
        </div>
      </TabPanel>
      <TabPanel id="stories" active={tab}>
        <StoriesPanel />
      </TabPanel>
      <TabPanel id="preferences" active={tab}>
        <PreferencesForm />
      </TabPanel>
      <TabPanel id="import" active={tab}>
        <div className="flex flex-col gap-4">
          <ReviewPanel />
          <ImportPanel />
        </div>
      </TabPanel>
      <TabPanel id="mining" active={tab}>
        <MiningPanel initialTarget={miningTarget ?? null} />
      </TabPanel>
    </div>
  );
}
