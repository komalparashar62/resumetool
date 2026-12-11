import { requireUser } from "@/lib/auth";
import { HubPage } from "@/components/shell/HubPage";

export default async function GrowthPage() {
  await requireUser();
  return (
    <HubPage
      title="Career Growth"
      description="See which skills your saved jobs ask for, plan learning, track goals and ask the career assistant. Learning progress never becomes professional experience or evidence."
      links={[
        { href: "/growth/gaps", title: "Skill gaps", description: "Requirement frequency across saved jobs with skill vs documentation gaps, denominators and filters." },
        { href: "/growth/learning", title: "Learning plan", description: "Lessons, practical exercises, quizzes and retrieved or user-provided resources." },
        { href: "/growth/roadmap", title: "Career roadmap", description: "Goals and milestones with target dates and progress." },
        { href: "/growth/assistant", title: "Career assistant", description: "Chat grounded in your approved profile, saved jobs and interview feedback, with citations." },
      ]}
    />
  );
}
