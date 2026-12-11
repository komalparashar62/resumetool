"use client";
import React, { useState } from "react";
import { Button, ButtonLink, Notice, PageHeader, Section, toast } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";
import { ImportPanel } from "./ImportPanel";
import { ReviewPanel } from "./ReviewPanel";
import { PreferencesForm } from "./PreferencesForm";
import { RecordSection } from "./RecordSection";

const STEPS = ["Import or enter manually", "Review and approve", "Targets and preferences", "Done"];
const SUGGESTED = ["DLMS", "D2i", "CORE", "CCMS", "Colorplast website"];

function SuggestedProjects() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    try {
      const r = await api<{ created: any[]; skipped: number }>("/api/profile/seed-projects", { body: {} });
      setDone(r.created.length ? `Added ${r.created.length} draft project(s). Fill in status, dates and details, then approve each one.` : "These projects already exist in your profile.");
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Optional: add suggested project names" description={`Creates draft projects named ${SUGGESTED.join(", ")} with no other data. Status and dates are not assumed — you fill them in and confirm.`}>
      {done ? <Notice tone="green">{done}</Notice> : <Button onClick={add} loading={busy}>Add suggested project names</Button>}
    </Section>
  );
}

/** First-run onboarding: import/manual → review/approve → preferences (skippable) → done. */
export function OnboardingWizard({ alreadyCompleted }: { alreadyCompleted: boolean }) {
  const [step, setStep] = useState(0);
  const [manual, setManual] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const finish = async () => {
    setFinishing(true);
    try {
      await api("/api/preferences/onboarding", { body: {} });
      setStep(3);
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setFinishing(false);
    }
  };
  return (
    <div>
      <PageHeader title="Set up your career profile" description="A few minutes now makes every resume and analysis grounded in facts you have approved. You can revisit any step later from Career Profile." />
      {alreadyCompleted && step === 0 && <div className="mb-4"><Notice tone="neutral">You completed onboarding before. You can run through it again to import more information.</Notice></div>}
      <ol className="mb-5 flex flex-wrap gap-2" aria-label="Onboarding progress">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={`rounded-full px-3 py-1 text-xs font-medium ${i === step ? "bg-indigo-600 text-white" : i < step ? "bg-indigo-100 text-indigo-800" : "bg-slate-100 text-slate-600"}`}>
            {i + 1}. {s}
            {i < step ? " (done)" : ""}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="flex flex-col gap-4">
          {!manual ? (
            <>
              <ImportPanel showHistory={false} onExtracted={() => setStep(1)} />
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setManual(true)}>I&apos;ll enter my details manually</Button>
                <Button variant="ghost" onClick={() => setStep(1)}>
                  Continue to review
                </Button>
              </div>
            </>
          ) : (
            <>
              <Notice tone="blue">Add at least your current or most recent role. Everything is saved as a draft; you approve it in the next step.</Notice>
              <RecordSection type="experiences" />
              <RecordSection type="skills" />
              <RecordSection type="education" />
              <div className="flex gap-2">
                <Button onClick={() => setManual(false)}>Back to import</Button>
                <Button variant="primary" onClick={() => setStep(1)}>
                  Continue to review
                </Button>
              </div>
            </>
          )}
          <SuggestedProjects />
        </div>
      )}

      {step === 1 && (
        <div className="flex flex-col gap-4">
          <ReviewPanel compact />
          <div className="flex gap-2">
            <Button onClick={() => setStep(0)}>Back</Button>
            <Button variant="primary" onClick={() => setStep(2)}>
              Continue
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-4">
          <PreferencesForm compact submitLabel="Save and continue" onSaved={finish} />
          <div className="flex gap-2">
            <Button onClick={() => setStep(1)}>Back</Button>
            <Button variant="ghost" onClick={finish} loading={finishing}>
              Skip for now
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <Section title="You're set up">
          <p className="text-sm text-slate-700">Next, paste a job description to see how your approved evidence matches it. You can keep refining your profile at any time.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <ButtonLink href="/jobs/new" variant="primary">
              Paste a job description
            </ButtonLink>
            <ButtonLink href="/profile">Open Career Profile</ButtonLink>
            <ButtonLink href="/profile?tab=mining">Mine more evidence</ButtonLink>
          </div>
        </Section>
      )}
    </div>
  );
}
