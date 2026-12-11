"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, Checkbox, EmptyState, ErrorState, Field, FixtureLabel, Input, LoadingState, Section, Select, Table, formatDate } from "@/components/ui";
import { PasteSourcesForm, type PastedSourceInput } from "@/components/research/PasteSourcesForm";

interface ListData {
  teardowns: { id: string; title: string; subject: string | null; job: { id: string; title: string; companyName: string | null } | null; stale: boolean; updatedAt: string; sectionCount: number; isFixture: boolean }[];
  jobs: { id: string; title: string; companyName: string | null }[];
}

export function TeardownList({ initialJobId }: { initialJobId?: string | null }) {
  const router = useRouter();
  const { data, error, isLoading, mutate } = useApi<ListData>("/api/teardowns");
  const [jobId, setJobId] = useState(initialJobId ?? "");
  const [product, setProduct] = useState("");
  const [useSearch, setUseSearch] = useState(true);
  const [pasted, setPasted] = useState<PastedSourceInput[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const create = async (sources: PastedSourceInput[]) => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ teardown: { id: string } }>("/api/teardowns", { method: "POST", body: { jobId, productName: product, useSearch, pastedSources: sources.map((s) => ({ url: s.url || null, title: s.title || null, text: s.text })) } });
      router.push(`/companies/teardowns/${r.teardown.id}`);
    } catch (e) {
      setErr(errorMessage(e));
      setBusy(false);
    }
  };

  if (isLoading && !data) return <LoadingState label="Loading teardowns…" />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  const effectiveJob = jobId || data.jobs[0]?.id || "";

  return (
    <div className="flex flex-col gap-4">
      <Section title="New product teardown" description="Choose the employer (job) and product. Sources come from web search and/or text you paste; observed facts must cite them, and metrics, roadmap and plans are always labelled as hypotheses.">
        {data.jobs.length === 0 ? (
          <EmptyState title="Add a job first" description="Teardowns are saved to a job so they can support that application." action={<Link className="text-indigo-700 underline" href="/jobs">Go to jobs</Link>} />
        ) : (
          <div className="flex flex-col gap-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Employer (job)" required>
                {(id) => <Select id={id} value={effectiveJob} onChange={(e) => setJobId(e.target.value)} options={data.jobs.map((j) => ({ value: j.id, label: `${j.companyName ?? "Unknown company"} — ${j.title}` }))} />}
              </Field>
              <Field label="Product name" required>
                {(id) => <Input id={id} value={product} onChange={(e) => setProduct(e.target.value)} placeholder="e.g. the employer's main product" />}
              </Field>
            </div>
            <Checkbox label="Search the web for public product sources (if a search provider is configured)" checked={useSearch} onChange={setUseSearch} />
            <details>
              <summary className="cursor-pointer text-sm font-medium text-slate-700">Paste product sources (optional{pasted.length ? `, ${pasted.length} added` : ""})</summary>
              <div className="mt-2">
                <PasteSourcesForm showNotes={false} submitLabel="Use these sources" onSubmit={(v) => setPasted(v.pastedSources)} />
              </div>
            </details>
            {err && (
              <p role="alert" className="text-sm text-red-700">
                {err}
              </p>
            )}
            <div>
              <Button variant="primary" loading={busy} disabled={!product.trim() || !effectiveJob} onClick={() => create(pasted)}>
                Create teardown
              </Button>
            </div>
          </div>
        )}
      </Section>
      <Section title="Saved teardowns">
        <Table
          columns={[
            { key: "title", label: "Teardown" },
            { key: "job", label: "Job" },
            { key: "updated", label: "Updated" },
          ]}
          empty={<p className="p-3 text-sm text-slate-500">No teardowns yet.</p>}
          rows={data.teardowns.map((t) => ({
            __key: t.id,
            title: (
              <span className="flex flex-wrap items-center gap-1">
                <Link className="font-medium text-indigo-700 underline" href={`/companies/teardowns/${t.id}`}>
                  {t.title}
                </Link>
                {t.stale && <Badge tone="amber">Stale</Badge>}
                <FixtureLabel isFixture={t.isFixture} />
              </span>
            ),
            job: t.job ? (
              <Link className="text-indigo-700 underline" href={`/jobs/${t.job.id}/company`}>
                {t.job.companyName ?? "Unknown"} — {t.job.title}
              </Link>
            ) : (
              "—"
            ),
            updated: `${formatDate(t.updatedAt, true)} · ${t.sectionCount}/10 sections written`,
          }))}
        />
      </Section>
    </div>
  );
}
