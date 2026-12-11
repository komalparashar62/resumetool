"use client";
import { useState } from "react";
import { ApiError, api, errorMessage } from "@/lib/client/api";
import { Button, Dialog, KeyValue, Notice, formatDate, toast } from "@/components/ui";

interface Preview {
  event: { summary: string; description: string; location: string | null; start: { dateTime: string; timeZone: string }; end: { dateTime: string; timeZone: string } };
  existingEventId: string | null;
  timeZoneSource: "override" | "interview" | "default_utc";
}

/**
 * "Add to Google Calendar" for one interview. Always shows a preview first and only creates/updates
 * the event after explicit confirmation. If Google is not connected, offers the .ics download instead.
 * Embeddable by the tracker/interview UI: <InterviewCalendar interviewId={id} />
 */
export function InterviewCalendar({ interviewId }: { interviewId: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [blocker, setBlocker] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tz = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
  const icsHref = `/api/interviews/${interviewId}/ics`;

  const load = async () => {
    setBusy(true);
    setBlocker(null);
    try {
      const r = await api<{ preview: Preview }>("/api/integrations/google/calendar", { method: "POST", body: { interviewId, timeZone: null } });
      setPreview(r.preview);
    } catch (e) {
      if (e instanceof ApiError && e.status === 424) setBlocker(e.message);
      else toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button loading={busy && !preview} onClick={load}>
        Add to Google Calendar…
      </Button>
      <a className="rounded-md px-2 py-1 text-sm text-slate-700 underline hover:bg-slate-100" href={icsHref} download>
        Download .ics
      </a>
      {blocker && (
        <Notice tone="amber">
          {blocker} You can still download the .ics file and import it into any calendar. <a className="underline" href="/settings?tab=integrations">Set up Google</a>
        </Notice>
      )}
      <Dialog
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview?.existingEventId ? "Update the Google Calendar event?" : "Create this Google Calendar event?"}
        footer={
          <>
            <Button onClick={() => setPreview(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await api<{ created: { eventId: string; htmlLink: string | null; updated: boolean } }>("/api/integrations/google/calendar", { method: "POST", body: { interviewId, timeZone: null, confirm: true } });
                  toast(r.created.updated ? "Calendar event updated" : "Calendar event created");
                  setPreview(null);
                } catch (e) {
                  if (e instanceof ApiError && e.status === 424) {
                    setBlocker(e.message);
                    setPreview(null);
                  } else toast(errorMessage(e), "red");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {preview?.existingEventId ? "Update event" : "Create event"}
            </Button>
          </>
        }
      >
        {preview && (
          <div className="flex flex-col gap-2 text-sm">
            <KeyValue
              items={[
                { label: "Title", value: preview.event.summary },
                { label: "Starts", value: `${formatDate(preview.event.start.dateTime, true)} (${preview.event.start.timeZone})` },
                { label: "Ends", value: formatDate(preview.event.end.dateTime, true) },
                { label: "Location", value: preview.event.location ?? "—" },
                { label: "Description", value: <span className="whitespace-pre-line">{preview.event.description}</span> },
              ]}
            />
            {preview.timeZoneSource === "default_utc" && <Notice tone="amber">This interview has no time zone recorded, so the event uses UTC{tz ? ` (your browser is in ${tz})` : ""}. Set the interview’s time zone in the tracker if this is wrong.</Notice>}
            <p className="text-xs text-slate-500">Only this one event is written to your primary calendar. No invitations are sent to anyone.</p>
          </div>
        )}
      </Dialog>
    </div>
  );
}
