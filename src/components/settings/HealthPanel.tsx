"use client";
import { useApi } from "@/lib/client/api";
import { Badge, ErrorState, KeyValue, LoadingState, Section, formatDate } from "@/components/ui";

interface Health {
  database: { path: string; migrationsApplied: number; integrity: string };
  dataDir: string;
  node: string;
  providers: { ai: { configured: boolean; provider: string | null; isFixture: boolean }; search: { configured: boolean; provider: string | null }; fixtureMode: boolean };
  time: string;
}

export function HealthPanel() {
  const { data, error, isLoading, mutate } = useApi<Health>("/api/settings/status");
  if (isLoading) return <LoadingState label="Checking…" />;
  if (error || !data) return <ErrorState error={error} onRetry={() => mutate()} />;
  return (
    <Section title="System health" description={`Checked ${formatDate(data.time, true)}`}>
      <KeyValue
        items={[
          { label: "Database", value: <Badge tone={data.database.integrity === "ok" ? "green" : "red"}>{data.database.integrity === "ok" ? "OK" : data.database.integrity}</Badge> },
          { label: "Database file", value: <code className="text-xs">{data.database.path}</code> },
          { label: "Migrations applied", value: String(data.database.migrationsApplied) },
          { label: "Data folder", value: <code className="text-xs">{data.dataDir}</code> },
          { label: "Node.js", value: data.node },
          { label: "AI provider", value: data.providers.ai.configured ? `${data.providers.ai.provider}${data.providers.ai.isFixture ? " (test fixtures)" : ""}` : "Not configured" },
          { label: "Search provider", value: data.providers.search.configured ? data.providers.search.provider : "Not configured" },
          { label: "Test mode", value: data.providers.fixtureMode ? <Badge tone="red">ON — fixture data, not real</Badge> : "Off" },
        ]}
      />
      <p className="mt-3 text-xs text-slate-500">Back up by copying the data folder while CareerOS is stopped. Restore by putting the folder back. See the README for details.</p>
    </Section>
  );
}
