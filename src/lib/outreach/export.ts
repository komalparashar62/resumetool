import { OUTREACH_TYPE_LABEL, type OutreachType } from "./checks";

export function outreachTitle(type: string, job: { title?: string | null; companyName?: string | null } | null): string {
  const label = OUTREACH_TYPE_LABEL[type as OutreachType] ?? type;
  if (!job) return label;
  return `${label} — ${job.title ?? "Role"}${job.companyName ? ` at ${job.companyName}` : ""}`;
}

export function outreachFilename(type: string, job: { title?: string | null; companyName?: string | null } | null, version: number, ext: "txt" | "md"): string {
  const parts = [type, job?.companyName, job?.title, `v${version}`].filter(Boolean).map((p) => String(p).replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, ""));
  return `${parts.join("_").slice(0, 100)}.${ext}`;
}

export function outreachToText(content: string): string {
  return content.trim() + "\n";
}

export function outreachToMarkdown(draft: { type: string; content: string; version: number; missingInfo?: string[] }, job: { title?: string | null; companyName?: string | null } | null): string {
  const lines = [`# ${outreachTitle(draft.type, job)}`, "", `_Version ${draft.version}_`, "", draft.content.trim(), ""];
  if (draft.missingInfo?.length) {
    lines.push("## Still to fill in", "", ...draft.missingInfo.map((m) => `- ${m}`), "");
  }
  return lines.join("\n");
}
