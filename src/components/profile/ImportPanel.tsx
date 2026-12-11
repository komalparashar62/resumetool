"use client";
import React, { useRef, useState } from "react";
import { Badge, Button, Field, FixtureLabel, Notice, Section, Select, Textarea, formatDate, toast } from "@/components/ui";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { RecordForm, useLinkOptions } from "./RecordForm";
import { TYPE_LABELS, type ProfileType } from "./fields";

interface ImportResult {
  import: { id: string; filename: string | null; rawText: string | null; status: string; warnings: string[] };
  unreadable: boolean;
  ai: "succeeded" | "not_configured" | "failed" | "skipped";
  aiError: string | null;
  created: Record<string, number>;
  isFixture: boolean;
}

const MANUAL_TYPES: ProfileType[] = ["experiences", "projects", "evidence", "skills", "education", "certifications"];

/** Raw text beside manual entry forms — the working path when AI is unavailable. */
export function ManualEntryBeside({ rawText }: { rawText: string }) {
  const [type, setType] = useState<ProfileType>("experiences");
  const [formKey, setFormKey] = useState(0);
  const links = useLinkOptions();
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div>
        <h3 className="mb-1 text-sm font-semibold">Extracted resume text</h3>
        <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800" tabIndex={0} aria-label="Extracted resume text">
          {rawText}
        </pre>
      </div>
      <div>
        <h3 className="mb-1 text-sm font-semibold">Enter facts manually</h3>
        <Field label="Record type">{(id) => <Select id={id} value={type} onChange={(e) => setType(e.target.value as ProfileType)} options={MANUAL_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t].one }))} />}</Field>
        <div className="mt-3">
          <RecordForm
            key={`${type}-${formKey}`}
            type={type}
            links={links}
            onSaved={() => {
              setFormKey((k) => k + 1);
            }}
            submitLabel={`Save ${TYPE_LABELS[type].one.toLowerCase()} as draft`}
          />
        </div>
        <p className="mt-2 text-xs text-slate-500">Saved items appear in Review as drafts; approve them when ready.</p>
      </div>
    </div>
  );
}

/** Resume import: upload PDF/DOCX/TXT or paste text. Creates drafts only. */
export function ImportPanel({ onExtracted, showHistory = true }: { onExtracted?: (r: ImportResult) => void; showHistory?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"file" | "text" | "retry" | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const history = useApi<{ imports: any[] }>(showHistory ? "/api/profile/import" : null);

  const handle = (r: ImportResult) => {
    setResult(r);
    history.mutate();
    if (r.ai === "succeeded") {
      toast("Resume extracted — review the draft items before approving");
      onExtracted?.(r);
    }
  };
  const uploadFile = async (file: File) => {
    setBusy("file");
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      handle(await api<ImportResult>("/api/profile/import", { form }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const submitText = async () => {
    setBusy("text");
    setError(null);
    try {
      handle(await api<ImportResult>("/api/profile/import", { body: { text } }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const retry = async (id: string) => {
    setBusy("retry");
    setError(null);
    try {
      handle(await api<ImportResult>(`/api/profile/import/${id}/extract`, { method: "POST" }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const openPrevious = async (id: string) => {
    try {
      const r = await api<{ import: any }>(`/api/profile/import/${id}`);
      setResult({ import: r.import, unreadable: r.import.status === "failed", ai: r.import.status === "extracted" || r.import.status === "reviewed" ? "succeeded" : "skipped", aiError: null, created: {}, isFixture: !!r.import.extraction?.isFixture });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Section title="Import your resume" description="Upload a PDF, DOCX or TXT file (max 10 MB) or paste the text. Everything extracted is saved as a draft for you to review — nothing is approved automatically.">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label htmlFor="resume-file" className="text-sm font-medium text-slate-700">
              Upload a file
            </label>
            <input id="resume-file" ref={fileRef} type="file" accept=".pdf,.docx,.txt" disabled={!!busy} onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0])} className="text-sm" />
            {busy === "file" && <p className="text-sm text-slate-600" role="status">Reading and extracting… this can take up to a minute.</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Field label="Or paste resume text">{(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} className="min-h-[140px]" />}</Field>
            <div>
              <Button variant="primary" onClick={submitText} disabled={!text.trim()} loading={busy === "text"}>
                Import pasted text
              </Button>
            </div>
          </div>
        </div>
        {error && (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {error}
          </p>
        )}
      </Section>

      {result && (
        <Section
          title={result.import.filename ? `Result: ${result.import.filename}` : "Result: pasted text"}
          actions={<FixtureLabel isFixture={result.isFixture} />}
        >
          {result.unreadable ? (
            <Notice tone="amber" title="We could not read enough text from this file">
              {result.import.warnings.join(" ")} Paste the text above, or add your details manually in the Experience, Projects and Evidence tabs.
            </Notice>
          ) : result.ai === "succeeded" ? (
            <Notice tone="green" title="Extraction complete — review required">
              Created drafts: {Object.entries(result.created).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${t}`).join(", ") || "see review list"}. Open Review to check uncertain fields and approve.
              {result.import.warnings.length > 0 && <span className="mt-1 block">{result.import.warnings.join(" ")}</span>}
              <details className="mt-2">
                <summary className="cursor-pointer text-sm font-medium">Show extracted text and add missing items manually</summary>
                <div className="mt-2">
                  <ManualEntryBeside rawText={result.import.rawText ?? ""} />
                </div>
              </details>
            </Notice>
          ) : (
            <div className="flex flex-col gap-3">
              <Notice tone={result.ai === "not_configured" ? "amber" : "red"} title={result.ai === "not_configured" ? "AI extraction unavailable" : result.ai === "failed" ? "AI extraction failed" : "Not extracted yet"}>
                {result.ai === "not_configured" ? "No AI provider is configured. The text was read successfully — use it to enter your details manually below, or configure a provider in Settings and retry." : (result.aiError ?? result.import.warnings.join(" "))}
                <div className="mt-2">
                  <Button onClick={() => retry(result.import.id)} loading={busy === "retry"}>
                    Retry AI extraction
                  </Button>
                </div>
              </Notice>
              <ManualEntryBeside rawText={result.import.rawText ?? ""} />
            </div>
          )}
        </Section>
      )}

      {showHistory && (history.data?.imports?.length ?? 0) > 0 && (
        <Section title="Previous imports">
          <ul className="divide-y divide-slate-100 text-sm">
            {history.data!.imports.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {i.filename ?? "Pasted text"} · {formatDate(i.createdAt, true)}{" "}
                  <Badge tone={i.status === "extracted" || i.status === "reviewed" ? "green" : i.status === "failed" ? "red" : "amber"}>{i.status === "pending" ? "Not extracted" : i.status === "failed" ? "Unreadable" : i.status}</Badge>
                </span>
                <span className="flex gap-1">
                  <Button variant="ghost" onClick={() => openPrevious(i.id)}>
                    View text
                  </Button>
                  {i.status === "pending" && (
                    <Button variant="ghost" onClick={() => retry(i.id)} loading={busy === "retry"}>
                      Retry extraction
                    </Button>
                  )}
                  {i.documentId && <span className="sr-only">Original stored in vault</span>}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
