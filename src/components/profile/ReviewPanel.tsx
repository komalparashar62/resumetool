"use client";
import React, { useState } from "react";
import { Badge, Button, Checkbox, Dialog, EmptyState, ErrorState, FixtureLabel, KeyValue, LoadingState, Notice, Section, toast } from "@/components/ui";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { FIELD_LABEL, TYPE_LABELS, recordTitle, dateRange, type ProfileType } from "./fields";
import { RecordForm, useLinkOptions } from "./RecordForm";
import { changeStatus } from "./RecordActions";

const ORDER: ProfileType[] = ["experiences", "projects", "evidence", "skills", "education", "certifications", "stories"];

function PersonalSuggestion({ imp, onApplied }: { imp: any; onApplied: () => void }) {
  const p = imp.personal;
  const [busy, setBusy] = useState(false);
  if (!p) return null;
  const fields = { fullName: p.full_name, headline: p.headline, email: p.email, phone: p.phone, city: p.city, country: p.country };
  const present = Object.entries(fields).filter(([, v]) => v);
  if (!present.length && !p.links?.length) return null;
  const apply = async () => {
    setBusy(true);
    try {
      const body: Record<string, unknown> = Object.fromEntries(present);
      const links = (p.links ?? []).filter((l: any) => /^https?:\/\//i.test(l.url));
      if (links.length) body.links = links;
      await api("/api/profile", { method: "PATCH", body });
      toast("Personal details updated");
      onApplied();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-md border border-slate-200 p-3">
      <p className="mb-2 text-sm font-medium">Personal details found in {imp.filename ?? "pasted text"}</p>
      <KeyValue items={[...present.map(([k, v]) => ({ label: FIELD_LABEL[k] ?? k.replace(/([A-Z])/g, " $1").replace(/^\w/, (c) => c.toUpperCase()), value: String(v) })), ...(p.links?.length ? [{ label: "Links", value: p.links.map((l: any) => l.url).join(", ") }] : [])]} />
      <Button className="mt-2" onClick={apply} loading={busy}>
        Use these personal details
      </Button>
    </div>
  );
}

/** Review imported / suggested draft items: edit inline, approve or reject individually or in bulk. */
export function ReviewPanel({ compact, onDone }: { compact?: boolean; onDone?: () => void }) {
  const { data, error, isLoading, mutate } = useApi<{ items: Record<string, any[]>; pending: { count: number }; imports: any[] }>("/api/profile/review");
  const links = useLinkOptions();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ type: ProfileType; item: any } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failures, setFailures] = useState<{ id: string; errors?: string[] }[]>([]);

  if (isLoading) return <LoadingState label="Loading items to review…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const all: { type: ProfileType; item: any }[] = ORDER.flatMap((t) => (data.items[t] ?? []).map((item) => ({ type: t, item })));
  const key = (t: string, id: string) => `${t}:${id}`;
  const toggle = (k: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(k);
      else n.delete(k);
      return n;
    });
  const bulk = async (action: "approve" | "reject") => {
    const items = all.filter((x) => selected.has(key(x.type, x.item.id))).map((x) => ({ type: x.type, id: x.item.id }));
    if (!items.length) return;
    setBusy(action);
    try {
      const r = await changeStatus(items, action);
      setFailures(r.results.filter((x) => !x.ok));
      setSelected(new Set());
      await mutate();
      onDone?.();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  const one = async (type: ProfileType, id: string, action: "approve" | "reject") => {
    setBusy(`${action}:${id}`);
    try {
      const r = await changeStatus([{ type, id }], action);
      setFailures(r.results.filter((x) => !x.ok));
      await mutate();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section
      title="Review and approve"
      description="Nothing imported or suggested is used until you approve it. Rejected items are never used as facts. Fields marked uncertain need your attention."
      actions={
        all.length > 0 ? (
          <>
            <Button onClick={() => setSelected(selected.size === all.length ? new Set() : new Set(all.map((x) => key(x.type, x.item.id))))}>{selected.size === all.length ? "Clear selection" : "Select all"}</Button>
            <Button variant="primary" disabled={!selected.size} loading={busy === "approve"} onClick={() => bulk("approve")}>
              Approve selected ({selected.size})
            </Button>
            <Button disabled={!selected.size} loading={busy === "reject"} onClick={() => bulk("reject")}>
              Reject selected
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        {data.imports.slice(0, 1).map((imp) => (
          <div key={imp.id} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
              Latest extraction: {imp.filename ?? "pasted text"} <FixtureLabel isFixture={imp.isFixture} />
              {imp.model && !imp.isFixture && <span className="text-xs">model {imp.model}</span>}
              <Button
                variant="ghost"
                onClick={async () => {
                  try {
                    await api(`/api/profile/import/${imp.id}`, { method: "PATCH", body: {} });
                    mutate();
                  } catch (e) {
                    toast(errorMessage(e), "red");
                  }
                }}
              >
                Dismiss import notes
              </Button>
            </div>
            {imp.missingFields?.length > 0 && <Notice tone="neutral" title="Not found in the resume">{imp.missingFields.join("; ")}. Add these manually if they apply.</Notice>}
            {imp.warnings?.length > 0 && <Notice tone="amber">{imp.warnings.join(" ")}</Notice>}
            <PersonalSuggestion imp={imp} onApplied={() => mutate()} />
          </div>
        ))}
        {failures.length > 0 && (
          <Notice tone="red" title="Some items could not be approved">
            <ul className="list-disc pl-5">
              {failures.map((f) => {
                const rec = all.find((x) => x.item.id === f.id);
                return (
                  <li key={f.id}>
                    {rec ? recordTitle(rec.type, rec.item) : f.id}: {f.errors?.join(" ")}
                  </li>
                );
              })}
            </ul>
          </Notice>
        )}
        {all.length === 0 ? (
          <EmptyState title="Nothing awaiting approval" description="Imported, mined and AI-suggested items will appear here as drafts for your review." />
        ) : (
          ORDER.filter((t) => (data.items[t] ?? []).length).map((t) => (
            <div key={t}>
              <h3 className="mb-1 text-sm font-semibold text-slate-800">
                {TYPE_LABELS[t].many} <span className="font-normal text-slate-500">({data.items[t].length})</span>
              </h3>
              <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
                {data.items[t].map((item) => {
                  const k = key(t, item.id);
                  const uncertain: string[] = item.uncertainFields ?? [];
                  return (
                    <li key={item.id} className={`flex flex-col gap-2 p-2 md:flex-row md:items-start ${uncertain.length ? "bg-amber-50/50" : ""}`}>
                      <div className="pt-0.5">
                        <Checkbox label={<span className="sr-only">Select {recordTitle(t, item)}</span>} checked={selected.has(k)} onChange={(on) => toggle(k, on)} />
                      </div>
                      <div className="min-w-0 flex-1 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{recordTitle(t, item)}</span>
                          <Badge tone="blue">From {item.source}</Badge>
                          {typeof item.confidence === "number" && <Badge tone={item.confidence < 0.6 ? "amber" : "neutral"}>Confidence {Math.round(item.confidence * 100)}%</Badge>}
                          {item.invalidatedReason && <Badge tone="red">Invalidated</Badge>}
                        </div>
                        {(t === "experiences" || t === "education") && <p className="text-xs text-slate-600">{dateRange(item)}</p>}
                        {t === "evidence" && item.metricValue && (
                          <p className="text-xs text-slate-600">
                            Metric: {item.metricValue}
                            {item.metricUnit ? ` ${item.metricUnit}` : ""} · {item.contribution === "team" ? "Team achievement" : item.contribution === "individual" ? "Individual" : "Contribution unknown"}
                          </p>
                        )}
                        {uncertain.length > 0 && (
                          <p className="mt-1 text-xs text-amber-900">
                            <span className="font-medium">Uncertain:</span> {uncertain.map((f) => FIELD_LABEL[f] ?? f).join(", ")}
                          </p>
                        )}
                        {item.sourceSpan && !compact && <p className="mt-1 text-xs italic text-slate-500">Source: “{item.sourceSpan}”</p>}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        <Button onClick={() => setEditing({ type: t, item })}>Edit</Button>
                        <Button variant="primary" loading={busy === `approve:${item.id}`} onClick={() => one(t, item.id, "approve")}>
                          Approve
                        </Button>
                        <Button loading={busy === `reject:${item.id}`} onClick={() => one(t, item.id, "reject")}>
                          Reject
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </div>
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing ? `Edit ${TYPE_LABELS[editing.type].one.toLowerCase()}` : "Edit"} wide>
        {editing && (
          <RecordForm
            type={editing.type}
            initial={editing.item}
            links={links}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              mutate();
            }}
          />
        )}
      </Dialog>
    </Section>
  );
}
