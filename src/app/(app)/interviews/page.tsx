import { requireUser } from "@/lib/auth";
import { HubPage } from "@/components/shell/HubPage";

export default async function InterviewsPage() {
  await requireUser();
  return (
    <HubPage
      title="Interview Studio"
      description="Preparation plans, your STAR story bank, text mock interviews and real interview feedback."
      links={[
        { href: "/interviews/plans", title: "Preparation plans", description: "Per-job questions, answer outlines, schedules and checklists." },
        { href: "/profile?tab=stories", title: "Story bank", description: "Approved STAR stories linked to evidence." },
        { href: "/interviews/practice", title: "Mock interviews", description: "One question at a time with rubric feedback. Pause and resume any time." },
        { href: "/interviews/feedback", title: "Interview feedback", description: "Record real questions, outcomes and lessons for future preparation." },
      ]}
    />
  );
}
