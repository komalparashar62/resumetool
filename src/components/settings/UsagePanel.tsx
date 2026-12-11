"use client";
import { useApi } from "@/lib/client/api";
import { ErrorState, KeyValue, LoadingState, Section, Table, TaskStatusBadge, formatDate } from "@/components/ui";

interface Summary {
  calls: number;
  failed: number;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
}
interface UsageResponse {
  last24h: Summary;
  last30d: Summary;
  recent: { id: string; workflow: string; status: string; provider: string | null; model: string | null; promptVersion: string | null; costUsd: number | null; error: string | null; createdAt: string; attempts: number | null }[];
}

const money = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;

export function UsagePanel() {
  const { data, error, isLoading, mutate } = useApi<UsageResponse>("/api/settings/usage");
  if (isLoading) return <LoadingState label="Loading usage…" />;
  if (error || !data) return <ErrorState error={error} onRetry={() => mutate()} />;
  const block = (s: Summary) => (
    <KeyValue
      items={[
        { label: "AI tasks", value: `${s.calls} (${s.failed} failed)` },
        { label: "Estimated cost", value: money(s.costUsd) },
        { label: "Tokens in / out", value: `${s.inputTokens.toLocaleString()} / ${s.outputTokens.toLocaleString()}` },
      ]}
    />
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Section title="Last 24 hours">{block(data.last24h)}</Section>
        <Section title="Last 30 days">{block(data.last30d)}</Section>
      </div>
      <p className="text-xs text-slate-500">Costs are estimates from public list prices and token counts. Your provider&apos;s invoice is the source of truth.</p>
      <Section title="Recent AI tasks">
        <Table
          columns={[
            { key: "when", label: "When" },
            { key: "workflow", label: "Task" },
            { key: "status", label: "Status" },
            { key: "model", label: "Provider / model" },
            { key: "cost", label: "Est. cost" },
            { key: "error", label: "Error" },
          ]}
          rows={data.recent.map((r) => ({
            when: formatDate(r.createdAt, true),
            workflow: (
              <span>
                {r.workflow}
                {r.promptVersion && <span className="block text-xs text-slate-500">{r.promptVersion}</span>}
              </span>
            ),
            status: <TaskStatusBadge status={r.status} />,
            model: `${r.provider ?? "—"} / ${r.model ?? "—"}`,
            cost: r.costUsd != null ? money(r.costUsd) : "—",
            error: r.error ? <span className="text-xs text-red-700">{r.error}</span> : "",
          }))}
          empty={<p className="p-3 text-sm text-slate-500">No AI tasks yet.</p>}
        />
      </Section>
    </div>
  );
}
