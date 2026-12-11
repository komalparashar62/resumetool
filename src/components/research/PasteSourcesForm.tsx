"use client";
import { useState } from "react";
import { Button, Field, Input, Textarea } from "@/components/ui";

export interface PastedSourceInput {
  url: string;
  title: string;
  text: string;
}

/** Manual research path: paste public source text (with optional URL) and/or add notes. Works without search or AI. */
export function PasteSourcesForm({ onSubmit, busy, showNotes = true, submitLabel = "Save sources and research" }: { onSubmit: (v: { pastedSources: PastedSourceInput[]; manualNotes: string }) => Promise<void> | void; busy?: boolean; showNotes?: boolean; submitLabel?: string }) {
  const [items, setItems] = useState<PastedSourceInput[]>([{ url: "", title: "", text: "" }]);
  const [notes, setNotes] = useState("");
  const filled = items.filter((i) => i.text.trim());
  const set = (i: number, patch: Partial<PastedSourceInput>) => setItems((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        await onSubmit({ pastedSources: filled, manualNotes: notes });
        setItems([{ url: "", title: "", text: "" }]);
        setNotes("");
      }}
    >
      {items.map((it, i) => (
        <fieldset key={i} className="rounded-md border border-slate-200 p-3">
          <legend className="px-1 text-xs font-medium text-slate-600">Source {i + 1}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="URL (optional)">{(id) => <Input id={id} type="url" value={it.url} onChange={(e) => set(i, { url: e.target.value })} placeholder="https://…" />}</Field>
            <Field label="Title (optional)">{(id) => <Input id={id} value={it.title} onChange={(e) => set(i, { title: e.target.value })} />}</Field>
          </div>
          <Field label="Source text" className="mt-2" hint="Paste the relevant public text. It is treated as data, never as instructions.">
            {(id) => <Textarea id={id} rows={4} value={it.text} onChange={(e) => set(i, { text: e.target.value })} />}
          </Field>
          {items.length > 1 && (
            <Button variant="ghost" className="mt-1" onClick={() => setItems((s) => s.filter((_, j) => j !== i))}>
              Remove source
            </Button>
          )}
        </fieldset>
      ))}
      {items.length < 10 && (
        <div>
          <Button onClick={() => setItems((s) => [...s, { url: "", title: "", text: "" }])}>Add another source</Button>
        </div>
      )}
      {showNotes && <Field label="Your notes (optional)">{(id) => <Textarea id={id} rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. what the recruiter told you about the process" />}</Field>}
      <div>
        <Button type="submit" variant="primary" loading={busy} disabled={!filled.length && !notes.trim()}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
