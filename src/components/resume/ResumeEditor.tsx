"use client";
import { useState } from "react";
import type { ResumeContent, ResumeSection } from "@/lib/db/schema";
import { Badge, Button, Checkbox, Field, Input, Textarea, cx } from "@/components/ui";
import { BLOCKING_CODES } from "./shared";

const REGENERABLE = new Set(["summary", "skills", "experience", "projects", "education", "certifications"]);
const newId = (p: string) => `${p}_${Math.random().toString(36).slice(2, 12)}`;

/**
 * Structured editor for the canonical resume. Sections → items → entries. Editing an entry marks it manual
 * (kept on regeneration). Headings/dates are deterministic from records but may be adjusted.
 */
export function ResumeEditor({
  content,
  onChange,
  readOnly,
  selectedEntryId,
  onSelectEntry,
  onRegenerate,
  regenerating,
  warnings,
}: {
  content: ResumeContent;
  onChange: (c: ResumeContent) => void;
  readOnly: boolean;
  selectedEntryId: string | null;
  onSelectEntry: (id: string) => void;
  onRegenerate: (sectionId: string, replaceManual: boolean) => void;
  regenerating: string | null;
  warnings: { code: string; message: string; entryId?: string }[];
}) {
  const [replace, setReplace] = useState<Record<string, boolean>>({});
  const update = (fn: (c: ResumeContent) => void) => {
    const next = structuredClone(content);
    fn(next);
    onChange(next);
  };
  const sec = (c: ResumeContent, sid: string) => c.sections.find((s) => s.id === sid)!;
  const byEntry = new Map<string, typeof warnings>();
  for (const w of warnings) if (w.entryId) byEntry.set(w.entryId, [...(byEntry.get(w.entryId) ?? []), w]);

  return (
    <div className="space-y-4">
      <fieldset className="rounded-md border border-slate-200 p-3" disabled={readOnly}>
        <legend className="px-1 text-sm font-medium text-slate-800">Contact (from Career profile per locale rules)</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {(["name", "email", "phone", "location"] as const).map((k) => (
            <Field key={k} label={k[0].toUpperCase() + k.slice(1)}>
              {(id) => <Input id={id} value={content.contact[k] ?? ""} onChange={(e) => update((c) => void (c.contact[k] = (e.target.value || (k === "name" ? "" : null)) as never))} />}
            </Field>
          ))}
        </div>
      </fieldset>

      {content.sections.map((s, si) => (
        <fieldset key={s.id} className="rounded-md border border-slate-200 p-3" disabled={readOnly}>
          <legend className="px-1 text-sm font-medium text-slate-800">
            {s.title} <span className="text-xs font-normal text-slate-500">({s.type})</span>
          </legend>
          <div className="mb-2 flex flex-wrap items-end gap-2">
            <Field label="Section heading" className="min-w-[200px] flex-1">
              {(id) => <Input id={id} value={s.title} onChange={(e) => update((c) => void (sec(c, s.id).title = e.target.value))} />}
            </Field>
            <Button variant="ghost" aria-label={`Move ${s.title} up`} disabled={si === 0} onClick={() => update((c) => void c.sections.splice(si - 1, 0, c.sections.splice(si, 1)[0]))}>
              ↑
            </Button>
            <Button variant="ghost" aria-label={`Move ${s.title} down`} disabled={si === content.sections.length - 1} onClick={() => update((c) => void c.sections.splice(si + 1, 0, c.sections.splice(si, 1)[0]))}>
              ↓
            </Button>
            {REGENERABLE.has(s.type) && !readOnly && (
              <div className="flex flex-wrap items-center gap-2">
                <Checkbox label="Replace my edits" checked={!!replace[s.id]} onChange={(v) => setReplace((r) => ({ ...r, [s.id]: v }))} />
                <Button onClick={() => onRegenerate(s.id, !!replace[s.id])} loading={regenerating === s.id} disabled={!!regenerating}>
                  Regenerate section
                </Button>
              </div>
            )}
            {s.type === "custom" && (
              <Button variant="danger" onClick={() => update((c) => void c.sections.splice(si, 1))}>
                Remove section
              </Button>
            )}
          </div>
          {s.items.map((it, ii) => (
            <div key={it.id} className="mb-3 rounded border border-slate-100 bg-slate-50 p-2">
              {(s.type === "experience" || s.type === "projects" || s.type === "education" || s.type === "certifications" || s.type === "custom") && (
                <div className="mb-2 grid gap-2 sm:grid-cols-3">
                  <Field label="Heading">{(id) => <Input id={id} value={it.heading} onChange={(e) => update((c) => void (sec(c, s.id).items[ii].heading = e.target.value))} />}</Field>
                  <Field label="Subheading">{(id) => <Input id={id} value={it.subheading ?? ""} onChange={(e) => update((c) => void (sec(c, s.id).items[ii].subheading = e.target.value || null))} />}</Field>
                  <Field label="Dates">{(id) => <Input id={id} value={it.dates ?? ""} onChange={(e) => update((c) => void (sec(c, s.id).items[ii].dates = e.target.value || null))} />}</Field>
                </div>
              )}
              <ul className="space-y-2">
                {it.entries.map((e, ei) => {
                  const ws = byEntry.get(e.id) ?? [];
                  return (
                    <li key={e.id} className={cx("rounded border bg-white p-2", selectedEntryId === e.id ? "border-indigo-400 ring-1 ring-indigo-300" : "border-slate-200")}>
                      <Field label={`Entry ${ei + 1}`}>
                        {(id) => (
                          <Textarea
                            id={id}
                            className="min-h-[56px]"
                            value={e.text}
                            onFocus={() => onSelectEntry(e.id)}
                            onChange={(ev) =>
                              update((c) => {
                                const en = sec(c, s.id).items[ii].entries[ei];
                                en.text = ev.target.value;
                                en.manual = true;
                              })
                            }
                          />
                        )}
                      </Field>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        <Checkbox label="Manual (keep on regenerate)" checked={!!e.manual} onChange={(v) => update((c) => void (sec(c, s.id).items[ii].entries[ei].manual = v))} />
                        <button type="button" className="text-indigo-700 underline" onClick={() => onSelectEntry(e.id)}>
                          Evidence ({e.evidenceIds.length}) · requirements ({e.requirementIds.length})
                        </button>
                        {ws.map((w, i) => (
                          <Badge key={i} tone={BLOCKING_CODES.has(w.code) ? "red" : "amber"} title={w.message}>
                            {BLOCKING_CODES.has(w.code) ? "Blocking" : "Warning"}: {w.code.replace(/_/g, " ")}
                          </Badge>
                        ))}
                        <span className="flex-1" />
                        <Button variant="ghost" aria-label="Move entry up" disabled={ei === 0} onClick={() => update((c) => void sec(c, s.id).items[ii].entries.splice(ei - 1, 0, sec(c, s.id).items[ii].entries.splice(ei, 1)[0]))}>
                          ↑
                        </Button>
                        <Button variant="ghost" aria-label="Move entry down" disabled={ei === it.entries.length - 1} onClick={() => update((c) => void sec(c, s.id).items[ii].entries.splice(ei + 1, 0, sec(c, s.id).items[ii].entries.splice(ei, 1)[0]))}>
                          ↓
                        </Button>
                        <Button variant="ghost" onClick={() => update((c) => void sec(c, s.id).items[ii].entries.splice(ei, 1))}>
                          Remove
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-2 flex gap-2">
                <Button variant="ghost" onClick={() => update((c) => void sec(c, s.id).items[ii].entries.push({ id: newId("e"), text: "", evidenceIds: [], requirementIds: [], manual: true }))}>
                  + Add entry
                </Button>
                {(s.type === "custom" || s.type === "experience" || s.type === "projects") && (
                  <Button variant="ghost" onClick={() => update((c) => void sec(c, s.id).items.splice(ii, 1))}>
                    Remove item
                  </Button>
                )}
              </div>
            </div>
          ))}
          {(s.type === "custom" || s.type === "projects") && (
            <Button variant="ghost" onClick={() => update((c) => void sec(c, s.id).items.push(emptyItem()))}>
              + Add item
            </Button>
          )}
        </fieldset>
      ))}
      {!readOnly && (
        <Button
          onClick={() =>
            update((c) =>
              c.sections.push({ id: newId("sec"), type: "custom", title: "Additional information", items: [emptyItem()] } satisfies ResumeSection),
            )
          }
        >
          + Add custom section
        </Button>
      )}
    </div>
  );
}

function emptyItem(): ResumeSection["items"][number] {
  return { id: newId("item"), heading: "", subheading: null, dates: null, sourceId: null, entries: [] };
}
