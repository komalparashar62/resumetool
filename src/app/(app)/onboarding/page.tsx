import { requireUser } from "@/lib/auth";
import { getPreferences } from "@/lib/services/settings";
import { OnboardingWizard } from "@/components/profile/OnboardingWizard";

export const metadata = { title: "Set up your profile — CareerOS" };

export default async function OnboardingPage() {
  const user = await requireUser();
  const prefs = getPreferences(user.id);
  return <OnboardingWizard alreadyCompleted={!!prefs.onboardingCompletedAt} />;
}
