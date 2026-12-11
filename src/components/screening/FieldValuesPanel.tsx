"use client";
import Link from "next/link";
import { useApi } from "@/lib/client/api";
import { CopyButton, ErrorState, LoadingState, Section } from "@/components/ui";

interface FieldValue {
  key: string;
  label: string;
  value: string | null;
  note?: string | null;
}

/** Copyable values for application forms. No browser extension and no auto-submit. */
export function FieldValuesPanel() {
  const { data, error, isLoading, mutate } = useApi<{ fields: FieldValue[] }>("/api/field-values");
  return (
    <Section title="Copyable field values" description="Copy these into application forms yourself. Edit them in your Career profile and Settings → Preferences.">
      {isLoading && <LoadingState />}
      {!!error && <ErrorState error={error} onRetry={() => mutate()} />}
      {data && (
        <dl className="divide-y divide-slate-100 text-sm">
          {data.fields.map((f) => (
            <div key={f.key} className="flex flex-wrap items-start justify-between gap-2 py-2">
              <div className="min-w-0 flex-1">
                <dt className="text-slate-500">{f.label}</dt>
                <dd className={f.value ? "break-words text-slate-900" : "text-slate-400"}>{f.value ?? "Not set"}</dd>
                {f.note && <p className="text-xs text-slate-500">{f.note}</p>}
              </div>
              {f.value ? <CopyButton text={f.value} /> : <span className="px-2 py-1 text-xs text-slate-400">—</span>}
            </div>
          ))}
        </dl>
      )}
      <p className="mt-2 text-xs text-slate-500">
        <Link href="/profile" className="underline">
          Edit profile
        </Link>{" "}
        ·{" "}
        <Link href="/settings" className="underline">
          Edit preferences
        </Link>
      </p>
    </Section>
  );
}
