"use client";
import { useState } from "react";
import { useApi } from "@/lib/client/api";
import { Badge, EmptyState, ErrorState, LoadingState, PageHeader, Section, Select, StaleBadge, formatDate } from "@/components/ui";
import { OUTREACH_TYPE_LABEL, type OutreachType } from "@/lib/outreach/checks";
import { DraftEditor } from "./DraftEditor";
import { ContactSuggestions, OutreachComposer } from "./OutreachComposer";
import { jobLabel, type EvidenceOption, type JobOption } from "./common";

interface Family {
  rootId: string;
  latest: any;
  versions: number;
  sentAt: string | null;
  sentChannel: string | null;
  job: { id: string; title: string; companyName: string | null } | null;
}

function DraftList({ families, selected, onSelect, showJob }: { families: Family[]; selected: string | null; onSelect: (id: string) => void; showJob?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100" aria-label="Saved drafts">
      {families.map((f) => {
        const active = selected === f.latest.id || selected === f.rootId;
        return (
          <li key={f.rootId}>
            <button type="button" onClick={() => onSelect(f.latest.id)} aria-current={active ? "true" : undefined} className={`w-full px-2 py-2 text-left text-sm hover:bg-slate-50 ${active ? "bg-indigo-50" : ""}`}>
              <span className="font-medium text-slate-900">{OUTREACH_TYPE_LABEL[f.latest.type as OutreachType] ?? f.latest.type}</span>
              {showJob && f.job && <span className="ml-1 text-slate-600">· {jobLabel(f.job)}</span>}
              <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                v{f.latest.version} · {f.versions} version(s) · {formatDate(f.latest.createdAt)}
                {f.sentAt ? <Badge tone="green">Sent {formatDate(f.sentAt)}</Badge> : <Badge>Draft</Badge>}
                <StaleBadge stale={f.latest.stale} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Job workspace tab: compose, contacts, drafts for this job. Uses h2 (the job layout renders the h1). */
export function JobOutreach({ jobId, evidence, aiConfigured }: { jobId: string; evidence: EvidenceOption[]; aiConfigured: boolean }) {
  const { data, error, isLoading, mutate } = useApi<{ drafts: Family[] }>(`/api/outreach?jobId=${jobId}`);
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Outreach</h2>
        <p className="text-sm text-slate-600">Cover letters, messages, screening answers and strategy for this job. Nothing is ever sent for you — copy, export, and record what you sent.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          <OutreachComposer
            jobId={jobId}
            evidence={evidence}
            aiConfigured={aiConfigured}
            onCreated={(id) => {
              mutate();
              setSelected(id);
            }}
          />
          <ContactSuggestions jobId={jobId} />
        </div>
        <div className="space-y-4">
          <Section title="Drafts for this job">
            {isLoading && <LoadingState />}
            {!!error && <ErrorState error={error} onRetry={() => mutate()} />}
            {data && !data.drafts.length && <EmptyState title="No drafts yet" description="Generate variants or save your own draft to start a history." />}
            {data && data.drafts.length > 0 && <DraftList families={data.drafts} selected={selected} onSelect={setSelected} />}
          </Section>
          {selected && (
            <Section>
              <DraftEditor
                key={selected}
                draftId={selected}
                onSelect={setSelected}
                onChanged={() => mutate()}
                onDeleted={() => {
                  setSelected(null);
                  mutate();
                }}
              />
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

/** Application Studio → Outreach: all drafts across jobs plus a composer with a job selector. */
export function OutreachLibrary({ jobs, evidence, aiConfigured }: { jobs: JobOption[]; evidence: EvidenceOption[]; aiConfigured: boolean }) {
  const [jobFilter, setJobFilter] = useState("");
  const { data, error, isLoading, mutate } = useApi<{ drafts: Family[] }>(`/api/outreach${jobFilter ? `?jobId=${jobFilter}` : ""}`);
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <div>
      <PageHeader title="Outreach" description="Every outreach draft and its history. Drafts cite approved evidence only, and you send everything yourself." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <OutreachComposer
          jobs={jobs}
          evidence={evidence}
          aiConfigured={aiConfigured}
          onCreated={(id) => {
            mutate();
            setSelected(id);
          }}
        />
        <div className="space-y-4">
          <Section title="All drafts" actions={<Select aria-label="Filter by job" value={jobFilter} onChange={(e) => setJobFilter(e.target.value)} options={[{ value: "", label: "All jobs" }, ...jobs.map((j) => ({ value: j.id, label: jobLabel(j) }))]} />}>
            {isLoading && <LoadingState />}
            {!!error && <ErrorState error={error} onRetry={() => mutate()} />}
            {data && !data.drafts.length && <EmptyState title="No outreach drafts" description={jobs.length ? "Create one with the composer." : "Save a job first, or write a manual draft without a job."} />}
            {data && data.drafts.length > 0 && <DraftList families={data.drafts} selected={selected} onSelect={setSelected} showJob />}
          </Section>
          {selected && (
            <Section>
              <DraftEditor
                key={selected}
                draftId={selected}
                onSelect={setSelected}
                onChanged={() => mutate()}
                onDeleted={() => {
                  setSelected(null);
                  mutate();
                }}
              />
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
