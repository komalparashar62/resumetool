"use client";
import { Section } from "@/components/ui";
import { LocaleRulesEditor } from "./LocaleRulesEditor";

/** ATS template description + editable country profiles. */
export function TemplatesView() {
  return (
    <div className="space-y-4">
      <Section title="ATS single-column template" description="The one conservative template used for every export. PDF, DOCX and TXT are generated from the same canonical structured resume.">
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          <li>Single column with selectable text; DejaVu Sans embedded in PDFs so characters render consistently.</li>
          <li>Standard section headings taken from the country profile (for example “Experience”, “Education”, or “Profile” instead of “Summary”).</li>
          <li>Contact details (name, email, phone, city, links) in the body text — never only in a header or footer. No photo, date of birth, marital status, ID numbers or full street address.</li>
          <li>No icons, tables, text boxes, columns or images. Bullets are plain text; DOCX uses ordinary paragraphs and list bullets.</li>
          <li>Page size (A4 or US Letter), date format and preferred length follow the country profile; job titles, employers, dates and education come from your records in reverse-chronological order.</li>
          <li>Every export is re-read with an independent text extractor and checked for section order, missing characters, contact and date integrity, page count, overflow and similarity to the canonical text. This cannot guarantee compatibility with every employer&apos;s applicant tracking system.</li>
        </ul>
      </Section>
      <Section title="Country profiles" description="Versioned locale rules: page size, length, spelling, date format, section labels, contact conventions, photo and personal-data handling, sources and review dates.">
        <LocaleRulesEditor />
      </Section>
    </div>
  );
}
