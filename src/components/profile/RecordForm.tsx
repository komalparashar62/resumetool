"use client";
import React, { useMemo, useState } from "react";
import { Button, Checkbox, Field, Input, Select, TagInput, Textarea, Badge, Notice, cx, toast } from "@/components/ui";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { FIELDS, FIELD_LABEL, TYPE_LABELS, recordTitle, type FieldDef, type ProfileType } from "./fields";

export function endpoint(type: ProfileType, id?: string): string {
  const base = type === "evidence" ? "/api/evidence" : type === "stories" ? "/api/stories" : `/api/profile/${type}`;
  return id ? `${base}/${id}` : base;
}

/** Lists used for linking records (experience for projects; parents for evidence; evidence for stories). */
export function useLinkOptions(enabled = true) {
  const exp = useApi<{ items: any[] }>(enabled ? "/api/profile/experiences" : null);
  const proj = useApi<{ items: any[] }>(enabled ? "/api/profile/projects" : null);
  const edu = useApi<{ items: any[] }>(enabled ? "/api/profile/education" : null);
  const cert = useApi<{ items: any[] }>(enabled ? "/api/profile/certifications" : null);
  const skills = useApi<{ items: any[] }>(enabled ? "/api/profile/skills" : null);
  const ev = useApi<{ items: any[] }>(enabled ? "/api/evidence" : null);
  return {
    experiences: exp.data?.items ?? [],
    projects: proj.data?.items ?? [],
    education: edu.data?.items ?? [],
    certifications: cert.data?.items ?? [],
    skills: skills.data?.items ?? [],
    evidence: ev.data?.items ?? [],
  };
}
export type LinkOptions = ReturnType<typeof useLinkOptions>;

function toFormValue(def: FieldDef, v: any): any {
  if (def.type === "tags") return Array.isArray(v) ? v : [];
  if (def.type === "checkbox") return !!v;
  if (def.type === "number") return v == null ? "" : String(v);
  return v ?? "";
}

function fromFormValue(def: FieldDef, v: any): any {
  if (def.type === "tags") return v;
  if (def.type === "checkbox") return !!v;
  if (def.type === "number") return v === "" ? null : Number(v);
  return typeof v === "string" && v.trim() === "" ? null : v;
}

/**
 * Generic create/edit form for profile records. Uncertain (imported/AI) fields are highlighted until edited.
 * On edit only changed fields are sent, so untouched uncertain flags remain visible.
 */
export function RecordForm({
  type,
  initial,
  links,
  onSaved,
  onCancel,
  defaults,
  submitLabel,
}: {
  type: ProfileType;
  initial?: any;
  links: LinkOptions;
  onSaved: (item: any, warnings: string[]) => void;
  onCancel?: () => void;
  defaults?: Record<string, any>;
  submitLabel?: string;
}) {
  const defs = FIELDS[type];
  const isEdit = !!initial?.id;
  const start = useMemo(() => {
    const src = { ...(defaults ?? {}), ...(initial ?? {}) };
    const v: Record<string, any> = {};
    for (const d of defs) v[d.key] = toFormValue(d, src[d.key]);
    if (type === "evidence") {
      v.parent = src.parentId ? `${src.parentType}:${src.parentId}` : "general";
      v.kind = src.kind ?? "achievement";
      v.contribution = src.contribution ?? "unknown";
    }
    if (type === "projects") v.confidentiality = src.confidentiality ?? "internal";
    if (type === "stories") v.evidenceIds = src.evidenceIds ?? [];
    return v;
  }, [initial?.id, initial?.updatedAt]);  
  const [values, setValues] = useState<Record<string, any>>(start);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const uncertain = new Set<string>(initial?.uncertainFields ?? []);

  const set = (k: string, v: any) => setValues((s) => ({ ...s, [k]: v }));

  const optionsFor = (d: FieldDef) => {
    if (type === "projects" && d.key === "experienceId") return [{ value: "", label: "Not linked" }, ...links.experiences.map((e) => ({ value: e.id, label: `${e.title} — ${e.employer}${e.status !== "approved" ? ` (${e.status})` : ""}` }))];
    if (type === "evidence" && d.key === "parent")
      return [
        { value: "general", label: "General (no parent)" },
        ...links.experiences.map((e) => ({ value: `experience:${e.id}`, label: `Role: ${e.title} — ${e.employer}` })),
        ...links.projects.map((p) => ({ value: `project:${p.id}`, label: `Project: ${p.name}${p.projectStatus ? ` (${p.projectStatus})` : " (status not set)"}` })),
        ...links.education.map((e) => ({ value: `education:${e.id}`, label: `Education: ${e.institution}` })),
        ...links.certifications.map((c) => ({ value: `certification:${c.id}`, label: `Certification: ${c.name}` })),
        ...links.skills.map((s) => ({ value: `skill:${s.id}`, label: `Skill: ${s.name}` })),
      ];
    return d.options ?? [];
  };

  const buildPayload = () => {
    const out: Record<string, any> = {};
    for (const d of defs) {
      if (d.key === "parent") continue;
      out[d.key] = fromFormValue(d, values[d.key]);
    }
    if (type === "evidence") {
      const p = String(values.parent ?? "general");
      if (p === "general") {
        out.parentType = "general";
        out.parentId = null;
      } else {
        const [pt, pid] = p.split(":");
        out.parentType = pt;
        out.parentId = pid;
      }
      out.kind = values.kind || "achievement";
      out.contribution = values.contribution || "unknown";
    }
    if (type === "projects") out.confidentiality = values.confidentiality || "internal";
    if (type === "stories") out.evidenceIds = values.evidenceIds ?? [];
    if (!isEdit) return out;
    // Only send changed fields.
    const base: Record<string, any> = {};
    for (const d of defs) if (d.key !== "parent") base[d.key] = fromFormValue(d, start[d.key]);
    const changed: Record<string, any> = {};
    for (const [k, v] of Object.entries(out)) {
      if (k === "parentType" || k === "parentId") continue;
      if (JSON.stringify(v) !== JSON.stringify(base[k])) changed[k] = v;
    }
    if (type === "evidence" && values.parent !== start.parent) {
      changed.parentType = out.parentType;
      changed.parentId = out.parentId;
    }
    if (type === "evidence") {
      if (values.kind !== start.kind) changed.kind = out.kind;
      if (values.contribution !== start.contribution) changed.contribution = out.contribution;
    }
    if (type === "projects" && values.confidentiality !== start.confidentiality) changed.confidentiality = out.confidentiality;
    if (type === "stories" && JSON.stringify(values.evidenceIds) !== JSON.stringify(start.evidenceIds)) changed.evidenceIds = out.evidenceIds;
    return changed;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      const payload = buildPayload();
      if (isEdit && Object.keys(payload).length === 0) {
        onSaved(initial, []);
        return;
      }
      const r = await api<{ item: any; warnings?: string[] }>(endpoint(type, initial?.id), { method: isEdit ? "PATCH" : "POST", body: payload });
      toast(`${TYPE_LABELS[type].one} saved${isEdit ? "" : " as draft"}`);
      onSaved(r.item, r.warnings ?? []);
    } catch (err) {
      const details = (err as any)?.details;
      if (Array.isArray(details)) {
        const fe: Record<string, string> = {};
        for (const i of details) if (i?.path?.[0]) fe[String(i.path[0])] = i.message;
        setFieldErrors(fe);
      }
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" aria-label={`${isEdit ? "Edit" : "Add"} ${TYPE_LABELS[type].one.toLowerCase()}`}>
      {initial?.sourceSpan && (
        <div className="rounded-md border border-slate-200 bg-slate-50 p-2 text-xs text-slate-700">
          <span className="font-medium">Source text:</span> “{initial.sourceSpan}”
          {typeof initial.confidence === "number" && <span className="ml-2 text-slate-500">Extraction confidence {Math.round(initial.confidence * 100)}%</span>}
        </div>
      )}
      {uncertain.size > 0 && (
        <Notice tone="amber" title="Check the highlighted fields">
          These were extracted with uncertainty: {[...uncertain].map((f) => FIELD_LABEL[f] ?? f).join(", ")}. Editing a field confirms it.
        </Notice>
      )}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {defs.map((d) => {
          const isUncertain = uncertain.has(d.key) || (d.key === "parent" && uncertain.has("parentId"));
          const label = isUncertain ? `${d.label} (uncertain)` : d.label;
          if (d.type === "checkbox")
            return (
              <div key={d.key} className={cx("flex items-end", isUncertain && "rounded-md ring-2 ring-amber-300")}>
                <Checkbox label={label} checked={!!values[d.key]} onChange={(v) => set(d.key, v)} />
              </div>
            );
          return (
            <Field key={d.key} label={label} required={d.required} hint={d.hint} error={fieldErrors[d.key]} className={cx(d.wide && "md:col-span-2", isUncertain && "rounded-md bg-amber-50 p-1 ring-2 ring-amber-300")}>
              {(id) =>
                d.type === "textarea" ? (
                  <Textarea id={id} value={values[d.key]} onChange={(e) => set(d.key, e.target.value)} required={d.required} />
                ) : d.type === "select" ? (
                  <Select id={id} value={values[d.key] ?? ""} onChange={(e) => set(d.key, e.target.value)} options={optionsFor(d)} />
                ) : d.type === "tags" ? (
                  <TagInput id={id} value={values[d.key] ?? []} onChange={(v) => set(d.key, v)} />
                ) : (
                  <Input
                    id={id}
                    type={d.type === "number" ? "number" : d.type === "url" ? "url" : "text"}
                    step={d.type === "number" ? "0.5" : undefined}
                    placeholder={d.type === "date" ? "YYYY-MM" : undefined}
                    value={values[d.key]}
                    onChange={(e) => set(d.key, e.target.value)}
                    required={d.required}
                  />
                )
              }
            </Field>
          );
        })}
      </div>
      {type === "stories" && (
        <fieldset className="rounded-md border border-slate-200 p-2">
          <legend className="px-1 text-sm font-medium text-slate-700">Evidence references</legend>
          {links.evidence.length === 0 ? (
            <p className="text-sm text-slate-500">No evidence yet. Add evidence in the Evidence tab.</p>
          ) : (
            <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
              {links.evidence.map((ev) => (
                <Checkbox
                  key={ev.id}
                  checked={(values.evidenceIds ?? []).includes(ev.id)}
                  onChange={(on) => set("evidenceIds", on ? [...(values.evidenceIds ?? []), ev.id] : (values.evidenceIds ?? []).filter((x: string) => x !== ev.id))}
                  label={
                    <span>
                      {recordTitle("evidence", ev)} <Badge tone={ev.status === "approved" ? "green" : "amber"}>{ev.status}</Badge>
                    </span>
                  }
                />
              ))}
            </div>
          )}
        </fieldset>
      )}
      {error && (
        <p className="text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" loading={saving}>
          {submitLabel ?? (isEdit ? "Save changes" : "Save as draft")}
        </Button>
      </div>
    </form>
  );
}
