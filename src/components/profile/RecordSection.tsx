"use client";
import React, { useState } from "react";
import Link from "next/link";
import { ApprovalBadge, Badge, Button, Dialog, EmptyState, ErrorState, LoadingState, Notice, Section, Select, StaleBadge, formatDate } from "@/components/ui";
import { useApi } from "@/lib/client/api";
import { FIELD_LABEL, STAGE_LABEL, TYPE_LABELS, dateRange, recordTitle, type ProfileType } from "./fields";
import { RecordForm, endpoint, useLinkOptions } from "./RecordForm";
import { DeleteButton, StatusButtons } from "./RecordActions";
import { EvidenceExtras } from "./EvidenceExtras";

const FILTERS = [
  { value: "active", label: "Active (draft + approved)" },
  { value: "draft", label: "Drafts awaiting approval" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "archived", label: "Archived" },
];

function Summary({ type, r, links }: { type: ProfileType; r: any; links: ReturnType<typeof useLinkOptions> }) {
  const bits: React.ReactNode[] = [];
  if (type === "experiences") {
    bits.push(dateRange(r));
    if (r.employmentType) bits.push(r.employmentType.replace(/_/g, " "));
    if (r.location) bits.push(r.location);
  } else if (type === "education") bits.push(dateRange(r));
  else if (type === "certifications") bits.push([r.issuer, r.issuedDate && `issued ${r.issuedDate}`, r.expiryDate && `expires ${r.expiryDate}`].filter(Boolean).join(" · ") || "No issuer/dates");
  else if (type === "skills") bits.push([r.category, r.proficiency && `${r.proficiency} (self-assessed)`, r.years != null && `${r.years} yrs`].filter(Boolean).join(" · ") || "No category");
  else if (type === "projects") {
    bits.push(r.projectStatus ? `Status: ${STAGE_LABEL[r.projectStatus]}` : "Status not set");
    bits.push(r.confidentiality);
    const exp = links.experiences.find((e) => e.id === r.experienceId);
    if (exp) bits.push(`${exp.title} — ${exp.employer}`);
    bits.push(dateRange(r));
  } else if (type === "evidence") {
    if (r.metricValue) bits.push(`${r.metricName ?? "Metric"}: ${r.metricValue}${r.metricUnit ? " " + r.metricUnit : ""}${r.timeframe ? ` over ${r.timeframe}` : ""}${r.baseline ? ` (baseline ${r.baseline})` : ""}`);
    else if (r.metricName) bits.push(`${r.metricName}: value not confirmed`);
    bits.push(r.contribution === "team" ? "Team achievement" : r.contribution === "individual" ? "Individual contribution" : "Contribution unknown");
    if (r.outcomeStage) bits.push(`Claims stage: ${STAGE_LABEL[r.outcomeStage]}`);
    const parent = r.parentId ? [...links.experiences, ...links.projects, ...links.education, ...links.certifications, ...links.skills].find((x) => x.id === r.parentId) : null;
    if (parent) bits.push(`Linked to ${parent.name ?? parent.title ?? parent.institution}`);
  } else if (type === "stories") {
    bits.push(`${r.evidenceIds.length} evidence reference(s)`);
    if (r.tags.length) bits.push(r.tags.join(", "));
    if (!r.result) bits.push("Result not recorded");
  }
  return <p className="mt-0.5 text-xs text-slate-600">{bits.filter(Boolean).join(" · ")}</p>;
}

/** List + CRUD + approval for one profile record type. */
export function RecordSection({ type, description, defaults, extraActions }: { type: ProfileType; description?: React.ReactNode; defaults?: Record<string, any>; extraActions?: (item: any) => React.ReactNode }) {
  const [filter, setFilter] = useState("active");
  const url = filter === "active" ? endpoint(type) : filter === "archived" ? `${endpoint(type)}?archived=1` : endpoint(type);
  const { data, error, isLoading, mutate } = useApi<{ items: any[] }>(url);
  const links = useLinkOptions();
  const [editing, setEditing] = useState<any | null>(null);
  const [adding, setAdding] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const labels = TYPE_LABELS[type];
  const items = (data?.items ?? []).filter((r) => (filter === "active" ? r.status === "draft" || r.status === "approved" : r.status === filter));
  const refresh = () => mutate();

  return (
    <Section
      title={labels.many}
      description={description}
      actions={
        <>
          <label className="sr-only" htmlFor={`filter-${type}`}>
            Filter {labels.many}
          </label>
          <Select id={`filter-${type}`} className="w-auto" value={filter} onChange={(e) => setFilter(e.target.value)} options={FILTERS} />
          <Button variant="primary" onClick={() => setAdding(true)}>
            Add {labels.one.toLowerCase()}
          </Button>
        </>
      }
    >
      {warnings.length > 0 && (
        <div className="mb-3">
          <Notice tone="amber" title="Approval changed">
            <ul className="list-disc pl-5">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={refresh} />
      ) : items.length === 0 ? (
        <EmptyState
          title={filter === "active" ? `No ${labels.many.toLowerCase()} yet` : `No ${FILTERS.find((f) => f.value === filter)?.label.toLowerCase()} items`}
          description={filter === "active" ? "Add items manually or import a resume. New items are drafts until you approve them." : undefined}
          action={
            filter === "active" ? (
              <Button variant="primary" onClick={() => setAdding(true)}>
                Add {labels.one.toLowerCase()}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 py-3 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-900">{recordTitle(type, r)}</span>
                  <ApprovalBadge status={r.status} />
                  {r.source !== "manual" && <Badge tone="blue">From {r.source}</Badge>}
                  {r.uncertainFields?.length > 0 && <Badge tone="amber">Uncertain: {r.uncertainFields.map((f: string) => FIELD_LABEL[f] ?? f).join(", ")}</Badge>}
                  {r.invalidatedReason && <Badge tone="red">Invalidated</Badge>}
                  {"stale" in r && <StaleBadge stale={r.stale} />}
                </div>
                <Summary type={type} r={r} links={links} />
                {r.invalidatedReason && <p className="mt-1 text-xs text-red-700">{r.invalidatedReason}. Re-link it to a record (or set it to General) before it can be approved again.</p>}
                {r.approvedAt && <p className="mt-0.5 text-xs text-slate-500">Approved {formatDate(r.approvedAt, true)} · revision {r.revision}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button onClick={() => setEditing(r)}>Edit</Button>
                <StatusButtons
                  type={type}
                  item={r}
                  onChanged={() => {
                    refresh();
                  }}
                />
                {extraActions?.(r)}
                {(type === "projects" || type === "experiences") && (
                  <Link className="rounded px-2 py-1 text-sm text-indigo-700 hover:bg-indigo-50" href={`/profile/mining?${type === "projects" ? "projectId" : "experienceId"}=${r.id}`}>
                    Mine evidence
                  </Link>
                )}
                <DeleteButton type={type} item={r} onDeleted={refresh} />
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={adding} onClose={() => setAdding(false)} title={`Add ${labels.one.toLowerCase()}`} wide>
        {adding && (
          <RecordForm
            type={type}
            links={links}
            defaults={defaults}
            onCancel={() => setAdding(false)}
            onSaved={() => {
              setAdding(false);
              refresh();
            }}
          />
        )}
      </Dialog>
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={`Edit ${labels.one.toLowerCase()}`} wide>
        {editing && (
          <div className="flex flex-col gap-4">
            <RecordForm
              type={type}
              initial={editing}
              links={links}
              onCancel={() => setEditing(null)}
              onSaved={(_item, w) => {
                setWarnings(w);
                setEditing(null);
                refresh();
              }}
            />
            {type === "evidence" && <EvidenceExtras id={editing.id} onChanged={refresh} />}
          </div>
        )}
      </Dialog>
    </Section>
  );
}
