import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  usePathname: () => "/profile",
  useSearchParams: () => new URLSearchParams(),
  redirect: () => {},
  notFound: () => {},
}));

import { ProfileWorkspace } from "@/components/profile/ProfileWorkspace";
import { OnboardingWizard } from "@/components/profile/OnboardingWizard";
import { MiningPanel } from "@/components/profile/MiningPanel";
import { RecordForm } from "@/components/profile/RecordForm";
import { PROFILE_TABS, FIELDS } from "@/components/profile/fields";

const links = { experiences: [], projects: [], education: [], certifications: [], skills: [], evidence: [] };

describe("profile UI renders (SSR smoke test)", () => {
  it("renders every profile tab", () => {
    for (const tab of PROFILE_TABS) {
      const html = renderToString(React.createElement(ProfileWorkspace, { initialTab: tab, miningTarget: null }));
      expect(html).toContain("Career Profile");
      expect(html).toContain('role="tablist"');
    }
  });
  it("renders onboarding, mining picker and every record form", () => {
    expect(renderToString(React.createElement(OnboardingWizard, { alreadyCompleted: false }))).toContain("Import or enter manually");
    expect(renderToString(React.createElement(MiningPanel, { initialTarget: null }))).toContain("What should we dig into?");
    for (const type of Object.keys(FIELDS) as (keyof typeof FIELDS)[]) {
      const html = renderToString(React.createElement(RecordForm, { type, links, onSaved: () => {}, initial: { id: "x", uncertainFields: ["startDate", "source_quote"], sourceSpan: "Quote", confidence: 0.3, status: "draft" } }));
      expect(html).toContain("Check the highlighted fields");
    }
  });
});
