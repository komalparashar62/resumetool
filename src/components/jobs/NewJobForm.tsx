"use client";
import React, { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Field, Input, Notice, Section, Textarea, toast } from "@/components/ui";
import { ApiError, api, errorMessage } from "@/lib/client/api";
import { DuplicateDialog, type DuplicateOutcome } from "./DuplicateDialog";
import type { DuplicateCandidate } from "./shared";

type Mode = "analyse" | "prepare" | "save";

export function NewJobForm({ aiConfigured, isFixture }: { aiConfigured: boolean; isFixture: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [language, setLanguage] = useState("");
  const [busy, setBusy] = useState<Mode | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [dup, setDup] = useState<{ jobId: string; candidates: DuplicateCandidate[]; mode: Mode } | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const continueWith = async (jobId: string, mode: Mode) => {
    try {
      if (mode === "prepare") {
        setStep("Starting application preparation…");
        try {
          await api(`/api/jobs/${jobId}/prepare`, { method: "POST", body: {} });
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) {
            setStep("Analysing job description…");
            await api(`/api/jobs/${jobId}/analyse`, { method: "POST", body: {} });
          } else throw e;
        }
      } else if (mode === "analyse") {
        setStep("Extracting requirements and matching your evidence…");
        await api(`/api/jobs/${jobId}/analyse`, { method: "POST", body: {} });
      }
      router.push(`/jobs/${jobId}`);
    } catch (e) {
      // The job is saved; analysis can be retried or done manually from the workspace.
      const msg = e instanceof ApiError && e.code === "provider_not_configured" ? "Job saved. AI is not configured — add requirements manually on the JD Analysis tab." : `Job saved, but analysis did not finish: ${errorMessage(e)}`;
      toast(msg, "red");
      router.push(`/jobs/${jobId}${e instanceof ApiError && e.code === "provider_not_configured" ? "/analysis" : ""}`);
    }
  };

  const submit = async (mode: Mode) => {
    setError(null);
    setUrlError(null);
    if (!text.trim() && !url.trim()) {
      setError("Paste the job description text or enter a public job URL.");
      return;
    }
    setBusy(mode);
    setStep(url.trim() && !text.trim() ? "Reading the job page…" : "Saving job…");
    try {
      const r = await api<{ job: { id: string }; duplicates: DuplicateCandidate[] }>("/api/jobs", {
        body: { text: text.trim() || null, url: url.trim() || null, title: title.trim() || null, company: company.trim() || null, location: location.trim() || null, language: language.trim() || null },
      });
      if (r.duplicates.length) {
        setDup({ jobId: r.job.id, candidates: r.duplicates, mode });
        setStep(null);
        return;
      }
      await continueWith(r.job.id, mode);
    } catch (e) {
      if (e instanceof ApiError && e.code === "url_extraction_failed") {
        setUrlError(e.message);
        setTimeout(() => textRef.current?.focus(), 0);
      } else setError(errorMessage(e));
      setStep(null);
    } finally {
      setBusy((b) => (b === mode ? null : b));
    }
  };

  const onDupDone = async (o: DuplicateOutcome) => {
    const mode = dup?.mode ?? "save";
    setDup(null);
    if (o.action === "open") {
      router.push(`/jobs/${o.jobId}`);
      return;
    }
    setBusy(mode);
    await continueWith(o.jobId, mode);
    setBusy(null);
  };

  return (
    <div className="space-y-4">
      {!aiConfigured && (
        <Notice tone="amber" title="AI provider not configured">
          Jobs are still saved with their original text. You can add and classify requirements manually and set match states yourself; scores are computed deterministically. <a className="underline" href="/settings?tab=providers">Configure a provider</a> to enable automatic extraction and matching.
        </Notice>
      )}
      {isFixture && <Notice tone="red">TEST MODE: AI output comes from deterministic test fixtures.</Notice>}
      <Section title="Job description" description="Paste the full job description, or enter a public job posting URL. Pages behind a login or paywall are never bypassed — paste the text instead.">
        <div className="grid gap-3">
          <Field label="Public job URL (optional)" hint="If you also paste the text, the text is used and the URL is kept as the source.">
            {(id) => <Input id={id} type="url" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />}
          </Field>
          {urlError && (
            <Notice tone="amber" title="The URL could not be read">
              {urlError} Paste the job description into the box below and save again — the URL will be kept as the source.
            </Notice>
          )}
          <Field label="Job description text" hint={`${text.length.toLocaleString()} characters. The original text is preserved exactly as an immutable version.`}>
            {(id) => <Textarea id={id} ref={textRef} className="min-h-[280px] font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the job description here…" />}
          </Field>
        </div>
      </Section>
      <Section title="Overrides (optional)" description="Values you enter here are kept and will not be overwritten by extraction.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Job title">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
          <Field label="Company">{(id) => <Input id={id} value={company} onChange={(e) => setCompany(e.target.value)} />}</Field>
          <Field label="Location" hint="Separate several locations with ; — you will confirm the target location later.">
            {(id) => <Input id={id} value={location} onChange={(e) => setLocation(e.target.value)} />}
          </Field>
          <Field label="JD language" hint="e.g. en, de, fr">
            {(id) => <Input id={id} value={language} onChange={(e) => setLanguage(e.target.value)} />}
          </Field>
        </div>
      </Section>
      {error && <Notice tone="red">{error}</Notice>}
      {step && (
        <p className="text-sm text-slate-600" role="status" aria-live="polite">
          {step}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => submit("analyse")} loading={busy === "analyse"} disabled={!!busy}>
          Save &amp; analyse
        </Button>
        <Button onClick={() => submit("prepare")} loading={busy === "prepare"} disabled={!!busy}>
          Prepare application
        </Button>
        <Button variant="ghost" onClick={() => submit("save")} loading={busy === "save"} disabled={!!busy}>
          Save only
        </Button>
        <ButtonLink href="/jobs" variant="ghost">
          Cancel
        </ButtonLink>
      </div>
      {dup && <DuplicateDialog open jobId={dup.jobId} candidates={dup.candidates} onClose={() => router.push(`/jobs/${dup.jobId}`)} onDone={onDupDone} />}
    </div>
  );
}
