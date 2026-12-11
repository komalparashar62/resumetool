"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, useApi } from "@/lib/client/api";
import { Badge, Button, ButtonLink, Checkbox, EmptyState, ErrorState, Field, LoadingState, Notice, PageHeader, Section, Select, toast } from "@/components/ui";
import { GrowthNav } from "./GrowthNav";

interface TermJob {
  jobId: string;
  jobTitle: string;
  companyName: string | null;
  mandatoryState: string;
  state: string;
  targetRole: boolean;
}
interface Term {
  key: string;
  term: string;
  categories: string[];
  frequency: number;
  sampleSize: number;
  frequencyPct: number;
  mandatory: number;
  preferred: number;
  unclear: number;
  covered: number;
  documentationGap: number;
  skillGap: number;
  notAssessed: number;
  gapType: string;
  score: number;
  jobs: TermJob[];
}
interface GapsResponse {
  sample: { selectedJobs: number; analysedJobs: number; excluded: { jobId: string; title: string; reason: string }[] };
  terms: Term[];
  totals: { terms: number; skillGapTerms: number; documentationGapTerms: number; coveredTerms: number; notAssessedTerms: number };
  method: string;
  candidates: { id: string; title: string; companyName: string | null; status: string; hasAnalysis: boolean; analysisStale: boolean }[];
  selectedJobIds: string[];
  targetRoles: string[];
  categories: string[];
  defaultCategories: string[];
}

const ALL_CATEGORIES = ["skill", "tool", "domain", "qualification", "language", "soft_skill", "licence", "experience", "responsibility", "location", "work_authorisation", "other"];
export const GAP_LABEL: Record<string, string> = { skill_gap: "Skill gap", documentation_gap: "Documentation gap", covered: "Covered by evidence", not_assessed: "Not assessed" };
const GAP_TONE: Record<string, "red" | "amber" | "green" | "neutral"> = { skill_gap: "red", documentation_gap: "amber", covered: "green", not_assessed: "neutral" };
const SEG = [
  { key: "skillGap", label: "Skill gap", cls: "bg-red-500" },
  { key: "documentationGap", label: "Documentation gap", cls: "bg-amber-400" },
  { key: "covered", label: "Covered", cls: "bg-green-500" },
  { key: "notAssessed", label: "Not assessed", cls: "bg-slate-300" },
] as const;

export function SkillGaps() {
  const router = useRouter();
  const [jobIds, setJobIds] = useState<string[] | null>(null); // null = default selection
  const [categories, setCategories] = useState<string[] | null>(null); // null = default categories
  const [mandatory, setMandatory] = useState("all");
  const [gapFilter, setGapFilter] = useState("gaps");
  const [selected, setSelected] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<unknown>(null);

  const url = useMemo(() => {
    const p = new URLSearchParams();
    if (jobIds) p.set("jobIds", jobIds.join(","));
    if (categories) p.set("categories", categories.length === ALL_CATEGORIES.length ? "all" : categories.join(","));
    p.set("mandatory", mandatory);
    return `/api/learning/gaps?${p.toString()}`;
  }, [jobIds, categories, mandatory]);
  const { data, error, isLoading, mutate } = useApi<GapsResponse>(url, { keepPreviousData: true });

  const effectiveJobIds = jobIds ?? data?.selectedJobIds ?? [];
  const effectiveCats = categories ?? data?.defaultCategories ?? [];
  const terms = (data?.terms ?? []).filter((t) => (gapFilter === "all" ? true : gapFilter === "gaps" ? t.gapType === "skill_gap" || t.gapType === "documentation_gap" : t.gapType === gapFilter));

  const generate = async () => {
    setGenerating(true);
    setGenError(null);
    try {
      await api("/api/learning/plan", { method: "POST", body: { skills: selected, jobIds: jobIds ?? null, categories: categories ?? null } });
      toast("Learning plan created");
      router.push("/growth/learning");
    } catch (e) {
      setGenError(e);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div>
      <PageHeader title="Skill gaps" description="How often your saved jobs ask for each requirement, compared with your approved evidence. All numbers are computed in code and reproducible." />
      <GrowthNav />
      {isLoading && !data && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && data.candidates.length === 0 && (
        <EmptyState title="No saved jobs yet" description="Save and analyse a few jobs first; skill gaps are aggregated from their requirement classifications." action={<ButtonLink href="/jobs">Go to Job Intelligence</ButtonLink>} />
      )}
      {data && data.candidates.length > 0 && (
        <div className="flex flex-col gap-4">
          <Section title="Sample and filters">
            <div className="grid gap-4 lg:grid-cols-3">
              <details className="rounded-md border border-slate-200 p-2" open={data.sample.analysedJobs === 0}>
                <summary className="cursor-pointer text-sm font-medium text-slate-700">
                  Jobs included ({effectiveJobIds.length} selected){jobIds === null && " — default: all non-archived analysed jobs"}
                </summary>
                <div className="mt-2 flex max-h-64 flex-col gap-1 overflow-y-auto">
                  {data.candidates.map((c) => (
                    <Checkbox
                      key={c.id}
                      label={
                        <span>
                          {c.title}
                          {c.companyName ? ` — ${c.companyName}` : ""} {!c.hasAnalysis && <Badge>no analysis</Badge>} {c.analysisStale && <Badge tone="amber">analysis stale</Badge>}
                        </span>
                      }
                      checked={effectiveJobIds.includes(c.id)}
                      onChange={(v) => setJobIds(v ? [...effectiveJobIds, c.id] : effectiveJobIds.filter((x) => x !== c.id))}
                    />
                  ))}
                </div>
                {jobIds !== null && (
                  <Button variant="ghost" className="mt-1" onClick={() => setJobIds(null)}>
                    Reset to default
                  </Button>
                )}
              </details>
              <fieldset className="rounded-md border border-slate-200 p-2">
                <legend className="px-1 text-sm font-medium text-slate-700">Requirement categories</legend>
                <div className="grid grid-cols-2 gap-1">
                  {ALL_CATEGORIES.map((c) => (
                    <Checkbox key={c} label={c.replace(/_/g, " ")} checked={effectiveCats.includes(c)} onChange={(v) => setCategories(v ? [...effectiveCats, c] : effectiveCats.filter((x) => x !== c))} />
                  ))}
                </div>
                {categories !== null && (
                  <Button variant="ghost" className="mt-1" onClick={() => setCategories(null)}>
                    Reset to default
                  </Button>
                )}
              </fieldset>
              <div className="flex flex-col gap-3">
                <Field label="Mandatory / preferred">
                  {(id) => (
                    <Select
                      id={id}
                      value={mandatory}
                      onChange={(e) => setMandatory(e.target.value)}
                      options={[
                        { value: "all", label: "All requirements" },
                        { value: "mandatory", label: "Mandatory only" },
                        { value: "preferred", label: "Preferred / unclear only" },
                      ]}
                    />
                  )}
                </Field>
                <Field label="Show">
                  {(id) => (
                    <Select
                      id={id}
                      value={gapFilter}
                      onChange={(e) => setGapFilter(e.target.value)}
                      options={[
                        { value: "gaps", label: "Skill and documentation gaps" },
                        { value: "skill_gap", label: "Skill gaps only" },
                        { value: "documentation_gap", label: "Documentation gaps only" },
                        { value: "covered", label: "Covered by evidence" },
                        { value: "not_assessed", label: "Not assessed" },
                        { value: "all", label: "All terms" },
                      ]}
                    />
                  )}
                </Field>
              </div>
            </div>
            <div className="mt-3 text-sm text-slate-700">
              <p>
                <b>Sample:</b> {data.sample.analysedJobs} analysed job(s) of {data.sample.selectedJobs} selected · {data.totals.terms} distinct terms ({data.totals.skillGapTerms} skill gaps, {data.totals.documentationGapTerms} documentation gaps, {data.totals.coveredTerms} covered, {data.totals.notAssessedTerms} not assessed).
              </p>
              <p className="mt-1 text-xs text-slate-500">{data.method}</p>
              <p className="mt-1 text-xs text-slate-500">
                Target roles used for the boost: {data.targetRoles.length ? data.targetRoles.join(", ") : <>none — set them in <Link className="underline" href="/profile">Career Profile → Preferences</Link></>}.
              </p>
              {data.sample.excluded.length > 0 && (
                <Notice tone="amber" title="Excluded from the sample">
                  <ul className="list-disc pl-5">
                    {data.sample.excluded.map((e) => (
                      <li key={e.jobId}>
                        <Link className="underline" href={`/jobs/${e.jobId}`}>
                          {e.title}
                        </Link>
                        : {e.reason}
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}
            </div>
          </Section>

          {data.sample.analysedJobs === 0 ? (
            <EmptyState title="No analysed jobs in the sample" description="Run the JD analysis on your saved jobs, or select jobs that have an analysis." />
          ) : (
            <>
              <Section title="Requirement frequency" description="Bar length = share of analysed jobs that require the term. Segments show, per job, whether your evidence covers it.">
                <ul className="mb-2 flex flex-wrap gap-3 text-xs text-slate-600" aria-label="Legend">
                  {SEG.map((s) => (
                    <li key={s.key} className="flex items-center gap-1">
                      <span className={`inline-block h-3 w-3 rounded-sm ${s.cls}`} aria-hidden /> {s.label}
                    </li>
                  ))}
                </ul>
                {terms.length === 0 ? (
                  <p className="text-sm text-slate-600">No terms match this view.</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {terms.slice(0, 25).map((t) => (
                      <li key={t.key} className="grid grid-cols-[minmax(8rem,14rem)_1fr_auto] items-center gap-2 text-sm">
                        <span className="truncate" title={t.term}>
                          {t.term}
                        </span>
                        <div className="h-4 w-full rounded bg-slate-100" aria-hidden>
                          <div className="flex h-4 overflow-hidden rounded" style={{ width: `${t.frequencyPct}%` }}>
                            {SEG.map((s) => {
                              const n = t[s.key];
                              return n > 0 ? <div key={s.key} className={s.cls} style={{ width: `${(100 * n) / t.frequency}%` }} title={`${s.label}: ${n}`} /> : null;
                            })}
                          </div>
                        </div>
                        <span className="whitespace-nowrap text-xs text-slate-700">
                          {t.frequency}/{t.sampleSize} jobs ({t.frequencyPct}%) · {GAP_LABEL[t.gapType]}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {terms.length > 25 && <p className="mt-2 text-xs text-slate-500">Chart shows the top 25 by priority; the table lists all {terms.length}.</p>}
              </Section>

              <Section
                title="Data table"
                description="Select up to 5 gaps to generate a learning plan."
                actions={
                  <Button variant="primary" disabled={!selected.length} loading={generating} onClick={generate}>
                    Generate learning plan ({selected.length}/5)
                  </Button>
                }
              >
                {!!genError && (
                  <div className="mb-3">
                    <ErrorState error={genError} title="Could not generate a plan" />
                    <p className="mt-1 text-sm text-slate-600">
                      Manual alternative: add your own learning tasks, goals and resources in <Link className="underline" href="/growth/learning">Learning plan</Link> and <Link className="underline" href="/growth/roadmap">Roadmap</Link>.
                    </p>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">Skill-gap frequency across {data.sample.analysedJobs} analysed jobs</caption>
                    <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <tr>
                        <th scope="col" className="px-2 py-2">
                          <span className="sr-only">Select</span>
                        </th>
                        <th scope="col" className="px-2 py-2">Term</th>
                        <th scope="col" className="px-2 py-2">Category</th>
                        <th scope="col" className="px-2 py-2">Jobs (of {data.sample.analysedJobs})</th>
                        <th scope="col" className="px-2 py-2">Mandatory</th>
                        <th scope="col" className="px-2 py-2">Preferred / unclear</th>
                        <th scope="col" className="px-2 py-2">Skill gap</th>
                        <th scope="col" className="px-2 py-2">Doc gap</th>
                        <th scope="col" className="px-2 py-2">Covered</th>
                        <th scope="col" className="px-2 py-2">Not assessed</th>
                        <th scope="col" className="px-2 py-2">Overall</th>
                        <th scope="col" className="px-2 py-2">Priority</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {terms.map((t) => {
                        const isGap = t.gapType === "skill_gap" || t.gapType === "documentation_gap";
                        const checked = selected.includes(t.key);
                        return (
                          <tr key={t.key} className="align-top">
                            <td className="px-2 py-2">
                              <input type="checkbox" aria-label={`Select ${t.term}`} disabled={!isGap || (!checked && selected.length >= 5)} checked={checked} onChange={(e) => setSelected(e.target.checked ? [...selected, t.key] : selected.filter((x) => x !== t.key))} />
                            </td>
                            <td className="px-2 py-2">
                              <details>
                                <summary className="cursor-pointer font-medium">{t.term}</summary>
                                <ul className="mt-1 text-xs text-slate-600">
                                  {t.jobs.map((j) => (
                                    <li key={j.jobId}>
                                      <Link className="underline" href={`/jobs/${j.jobId}`}>
                                        {j.jobTitle}
                                        {j.companyName ? ` — ${j.companyName}` : ""}
                                      </Link>{" "}
                                      ({j.mandatoryState}; {GAP_LABEL[j.state]}
                                      {j.targetRole ? "; target role" : ""})
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            </td>
                            <td className="px-2 py-2">{t.categories.join(", ")}</td>
                            <td className="px-2 py-2">
                              {t.frequency}/{t.sampleSize} ({t.frequencyPct}%)
                            </td>
                            <td className="px-2 py-2">{t.mandatory}</td>
                            <td className="px-2 py-2">{t.preferred + t.unclear}</td>
                            <td className="px-2 py-2">{t.skillGap}</td>
                            <td className="px-2 py-2">{t.documentationGap}</td>
                            <td className="px-2 py-2">{t.covered}</td>
                            <td className="px-2 py-2">{t.notAssessed}</td>
                            <td className="px-2 py-2">
                              <Badge tone={GAP_TONE[t.gapType]}>{GAP_LABEL[t.gapType]}</Badge>
                            </td>
                            <td className="px-2 py-2">{t.score}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-xs text-slate-500">A documentation gap means related experience may exist but your approved evidence does not show it clearly — consider documenting real work in Career Profile. A skill gap means no supporting evidence was found.</p>
              </Section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
