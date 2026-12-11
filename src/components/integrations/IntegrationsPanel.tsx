"use client";
import { useEffect, useState } from "react";
import { useApi } from "@/lib/client/api";
import { ErrorState, LoadingState, Notice } from "@/components/ui";
import { GooglePanel, type GoogleStatus } from "./GooglePanel";
import { SyncSuggestions } from "./SyncSuggestions";
import { AdzunaPanel, SchedulerPanel, SmtpPanel, type AdzunaStatus, type OptIns, type SmtpStatus } from "./ServicePanels";

interface IntegrationsResponse {
  google: GoogleStatus;
  smtp: SmtpStatus;
  adzuna: AdzunaStatus;
  optIns: OptIns;
}

/** Settings → Integrations: Google (Gmail/Calendar), email suggestions, SMTP alerts, Adzuna and scheduler status. */
export function IntegrationsPanel() {
  const { data, error, isLoading, mutate } = useApi<IntegrationsResponse>("/api/integrations");
  const [version, setVersion] = useState(0);
  const [flash, setFlash] = useState<{ tone: "green" | "red"; text: string } | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("google") === "connected") setFlash({ tone: "green", text: "Google connected. You can now sync Gmail and add confirmed interviews to Calendar." });
    else if (p.get("google_error")) setFlash({ tone: "red", text: p.get("google_error")! });
  }, []);
  const refresh = () => {
    mutate();
    setVersion((v) => v + 1);
  };
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => mutate()} />;
  if (!data) return null;
  return (
    <div className="flex flex-col gap-4">
      {flash && <Notice tone={flash.tone}>{flash.text}</Notice>}
      <GooglePanel google={data.google} onChanged={refresh} />
      {(data.google.connected || data.google.lastSyncAt) && <SyncSuggestions version={version} />}
      <SmtpPanel smtp={data.smtp} optIns={data.optIns} onChanged={refresh} />
      <AdzunaPanel adzuna={data.adzuna} onChanged={refresh} />
      <SchedulerPanel version={version} onChanged={refresh} />
    </div>
  );
}
