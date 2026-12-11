"use client";
import type { ResumeContent } from "@/lib/db/schema";
import { cx } from "@/components/ui";

/**
 * HTML approximation of the single-column ATS template (the PDF/DOCX are rendered server-side from the same
 * canonical content). Contact details in the body, standard headings, no icons/tables/images.
 */
export function ResumePreview({ content, pageSize, selectedEntryId, onSelectEntry }: { content: ResumeContent; pageSize: "A4" | "LETTER"; selectedEntryId?: string | null; onSelectEntry?: (id: string) => void }) {
  const contact = [content.contact.email, content.contact.phone, content.contact.location, ...content.contact.links.map((l) => l.url)].filter(Boolean).join(" | ");
  return (
    <div className="overflow-x-auto rounded-md border border-slate-200 bg-slate-100 p-3">
      <article
        aria-label="Resume preview"
        className="mx-auto bg-white px-8 py-7 text-[12px] leading-snug text-slate-900 shadow-sm"
        style={{ width: "100%", maxWidth: pageSize === "LETTER" ? 640 : 620, minHeight: pageSize === "LETTER" ? 828 : 877, fontFamily: "DejaVu Sans, Verdana, Arial, sans-serif" }}
      >
        <p className="text-[18px] font-bold">{content.contact.name || "Name not set"}</p>
        {contact && <p className="mt-0.5 text-[11px]">{contact}</p>}
        {content.sections.map((s) => {
          const has = s.items.some((i) => i.heading || i.subheading || i.dates || i.entries.some((e) => e.text.trim()));
          if (!has) return null;
          const prose = s.type === "summary" || s.type === "skills";
          return (
            <section key={s.id} className="mt-3">
              <p className="border-b border-slate-400 pb-0.5 text-[13px] font-bold">{s.title}</p>
              {s.items.map((i) => (
                <div key={i.id} className="mt-1.5">
                  {i.heading && <p className="font-bold">{i.heading}</p>}
                  {(i.subheading || i.dates) && <p className="text-[11px] text-slate-700">{[i.subheading, i.dates].filter(Boolean).join(" | ")}</p>}
                  {prose ? (
                    i.entries.filter((e) => e.text.trim()).map((e) => (
                      <p key={e.id} onClick={() => onSelectEntry?.(e.id)} className={cx("mt-0.5 cursor-pointer rounded px-0.5", selectedEntryId === e.id && "bg-indigo-50 ring-1 ring-indigo-300")}>
                        {e.text}
                      </p>
                    ))
                  ) : (
                    <ul className="mt-0.5 list-disc pl-5">
                      {i.entries
                        .filter((e) => e.text.trim())
                        .map((e) => (
                          <li key={e.id} onClick={() => onSelectEntry?.(e.id)} className={cx("cursor-pointer rounded px-0.5", selectedEntryId === e.id && "bg-indigo-50 ring-1 ring-indigo-300")}>
                            {e.text}
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </article>
    </div>
  );
}
