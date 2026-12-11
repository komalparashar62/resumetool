import "server-only";
import path from "node:path";
import PDFDocument from "pdfkit";
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import type { LocaleRuleSet, ResumeContent } from "../../db/schema";
import { canonicalLines, resumeToPlainText, type CanonicalLine } from "../../resume/text";

/**
 * Renderers for the single conservative ATS template ("ats-single-column"): one column, selectable text,
 * standard headings from locale section labels, contact details in the body, no icons/tables/images/text boxes.
 * All three formats iterate the same canonical lines.
 */
export const TEMPLATE_ID = "ats-single-column";
const FONT_DIR = () => path.join(process.cwd(), "node_modules/dejavu-fonts-ttf/ttf");
const MARGIN = 54; // 0.75in

const STYLE: Record<CanonicalLine["kind"], { font: "Body" | "Bold"; size: number; gap: number }> = {
  name: { font: "Bold", size: 16, gap: 2 },
  contact: { font: "Body", size: 9.5, gap: 2 },
  spacer: { font: "Body", size: 6, gap: 0 },
  heading: { font: "Bold", size: 11.5, gap: 3 },
  itemHeading: { font: "Bold", size: 10.5, gap: 0 },
  itemMeta: { font: "Body", size: 9.5, gap: 2 },
  bullet: { font: "Body", size: 10, gap: 1.5 },
  paragraph: { font: "Body", size: 10, gap: 2 },
};
const BULLET_INDENT = 12;

export interface PdfRenderResult {
  buffer: Buffer;
  pageCount: number;
  unsupportedGlyphs: string[];
  overflowTokens: string[];
}

export async function renderPdf(content: ResumeContent, rules: LocaleRuleSet, opts: { draft?: boolean; title?: string } = {}): Promise<PdfRenderResult> {
  const doc = new PDFDocument({
    size: rules.pageSize === "LETTER" ? "LETTER" : "A4",
    margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    bufferPages: true,
    info: { Title: opts.title ?? `${content.contact.name} — Resume`, Author: content.contact.name, Subject: opts.draft ? "Draft — not validated" : "Resume", Creator: "CareerOS" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("Body", path.join(FONT_DIR(), "DejaVuSans.ttf"));
  doc.registerFont("Bold", path.join(FONT_DIR(), "DejaVuSans-Bold.ttf"));
  const width = doc.page.width - MARGIN * 2;
  const lines = canonicalLines(content);

  // Glyph coverage (fontkit font behind pdfkit's embedded font).
  const unsupported = new Set<string>();
  for (const f of ["Body", "Bold"] as const) {
    doc.font(f);
    const fk = (doc as unknown as { _font?: { font?: { hasGlyphForCodePoint?: (cp: number) => boolean } } })._font?.font;
    if (!fk?.hasGlyphForCodePoint) continue;
    for (const l of lines) {
      if (STYLE[l.kind].font !== f) continue;
      for (const ch of l.text) {
        const cp = ch.codePointAt(0)!;
        if (cp < 32 || /\s/.test(ch)) continue;
        if (!fk.hasGlyphForCodePoint(cp)) unsupported.add(ch);
      }
    }
  }

  const overflow = new Set<string>();
  for (const l of lines) {
    const st = STYLE[l.kind];
    doc.font(st.font).fontSize(st.size);
    if (l.kind === "spacer") {
      doc.moveDown(0.4);
      continue;
    }
    const avail = l.kind === "bullet" ? width - BULLET_INDENT : width;
    for (const tok of l.text.split(/\s+/)) if (tok && doc.widthOfString(tok) > avail) overflow.add(tok);
    if (l.kind === "bullet") {
      const y = doc.y;
      // keep the bullet with its first line
      if (y + st.size * 1.4 > doc.page.height - MARGIN) doc.addPage();
      const y0 = doc.y;
      doc.text("•", MARGIN, y0, { width: BULLET_INDENT, lineBreak: false });
      doc.text(l.text, MARGIN + BULLET_INDENT, y0, { width: avail, align: "left" });
      doc.x = MARGIN;
    } else {
      if (l.kind === "heading" && doc.y + 40 > doc.page.height - MARGIN) doc.addPage();
      doc.text(l.text, MARGIN, doc.y, { width, align: "left" });
      if (l.kind === "heading") {
        const y = doc.y + 1;
        doc.save().lineWidth(0.5).strokeColor("#888888").moveTo(MARGIN, y).lineTo(MARGIN + width, y).stroke().restore();
      }
    }
    if (st.gap) doc.y += st.gap;
  }
  const pageCount = doc.bufferedPageRange().count;
  doc.end();
  const buffer = await done;
  return { buffer, pageCount, unsupportedGlyphs: [...unsupported], overflowTokens: [...overflow] };
}

const TWIP = { A4: { width: 11906, height: 16838 }, LETTER: { width: 12240, height: 15840 } };

export async function renderDocx(content: ResumeContent, rules: LocaleRuleSet, opts: { draft?: boolean; title?: string } = {}): Promise<Buffer> {
  const paras: Paragraph[] = [];
  for (const l of canonicalLines(content)) {
    switch (l.kind) {
      case "name":
        paras.push(new Paragraph({ children: [new TextRun({ text: l.text, bold: true, size: 32 })], spacing: { after: 60 } }));
        break;
      case "contact":
        paras.push(new Paragraph({ children: [new TextRun({ text: l.text, size: 19 })], spacing: { after: 120 } }));
        break;
      case "spacer":
        break;
      case "heading":
        paras.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: l.text, bold: true, size: 23, color: "000000" })], spacing: { before: 200, after: 80 } }));
        break;
      case "itemHeading":
        paras.push(new Paragraph({ children: [new TextRun({ text: l.text, bold: true, size: 21 })], spacing: { before: 100 } }));
        break;
      case "itemMeta":
        paras.push(new Paragraph({ children: [new TextRun({ text: l.text, size: 19 })], spacing: { after: 40 } }));
        break;
      case "bullet":
        paras.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun({ text: l.text, size: 20 })], alignment: AlignmentType.LEFT }));
        break;
      case "paragraph":
        paras.push(new Paragraph({ children: [new TextRun({ text: l.text, size: 20 })], spacing: { after: 60 } }));
        break;
    }
  }
  const size = TWIP[rules.pageSize === "LETTER" ? "LETTER" : "A4"];
  const doc = new Document({
    creator: "CareerOS",
    title: opts.title ?? `${content.contact.name} — Resume`,
    subject: opts.draft ? "Draft — not validated" : "Resume",
    styles: { default: { document: { run: { font: "Arial" } } } },
    sections: [{ properties: { page: { size, margin: { top: 1080, bottom: 1080, left: 1080, right: 1080 } } }, children: paras }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}

export function renderTxt(content: ResumeContent): Buffer {
  return Buffer.from(resumeToPlainText(content), "utf8");
}

/** Independent text extraction from the produced files. */
export async function extractPdfText(buf: Buffer): Promise<{ text: string; pageCount: number }> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const r = await extractText(pdf, { mergePages: true });
  return { text: r.text, pageCount: r.totalPages };
}

export async function extractDocxText(buf: Buffer): Promise<string> {
  const r = await mammoth.extractRawText({ buffer: buf });
  return r.value;
}
