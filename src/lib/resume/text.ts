/**
 * Canonical line model + plain-text builder. PDF, DOCX and TXT renderers all iterate `canonicalLines`, so every
 * format carries exactly the same text in the same order. `resumeToPlainText` is also used for keyword coverage.
 */
import type { ResumeContent, ResumeSection } from "../db/schema";

export type LineKind = "name" | "contact" | "heading" | "itemHeading" | "itemMeta" | "bullet" | "paragraph" | "spacer";
export interface CanonicalLine {
  kind: LineKind;
  text: string;
  sectionId?: string;
  entryId?: string;
}

/** Sections whose entries are prose/lines rather than bullets. */
export function isParagraphSection(type: ResumeSection["type"]) {
  return type === "summary" || type === "skills";
}

export function contactLine(c: ResumeContent["contact"]): string {
  return [c.email, c.phone, c.location, ...c.links.map((l) => l.url)].filter((x): x is string => !!x && !!x.trim()).join(" | ");
}

export function canonicalLines(content: ResumeContent): CanonicalLine[] {
  const out: CanonicalLine[] = [];
  out.push({ kind: "name", text: content.contact.name || "Name not set" });
  const cl = contactLine(content.contact);
  if (cl) out.push({ kind: "contact", text: cl });
  for (const s of content.sections) {
    const hasContent = s.items.some((i) => i.heading || i.subheading || i.dates || i.entries.some((e) => e.text.trim()));
    if (!hasContent) continue;
    out.push({ kind: "spacer", text: "" });
    out.push({ kind: "heading", text: s.title, sectionId: s.id });
    for (const item of s.items) {
      if (item.heading?.trim()) out.push({ kind: "itemHeading", text: item.heading.trim(), sectionId: s.id });
      const meta = [item.subheading, item.dates].filter((x): x is string => !!x && !!x.trim()).join(" | ");
      if (meta) out.push({ kind: "itemMeta", text: meta, sectionId: s.id });
      for (const e of item.entries) {
        const t = e.text.replace(/\s+/g, " ").trim();
        if (!t) continue;
        out.push({ kind: isParagraphSection(s.type) ? "paragraph" : "bullet", text: t, sectionId: s.id, entryId: e.id });
      }
    }
  }
  return out;
}

/** Plain-text resume (TXT export and keyword coverage). Pure and deterministic. */
export function resumeToPlainText(content: ResumeContent): string {
  const lines: string[] = [];
  for (const l of canonicalLines(content)) {
    if (l.kind === "spacer") lines.push("");
    else if (l.kind === "heading") lines.push(l.text.toUpperCase());
    else if (l.kind === "bullet") lines.push(`- ${l.text}`);
    else lines.push(l.text);
  }
  return lines.join("\n").trim() + "\n";
}

/** All entries with their section, for checks and diffs. */
export function allEntries(content: ResumeContent) {
  return content.sections.flatMap((s) => s.items.flatMap((i) => i.entries.map((e) => ({ entry: e, section: s, item: i }))));
}
