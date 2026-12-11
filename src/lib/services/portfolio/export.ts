import "server-only";
import path from "node:path";
import { artifactBlocks, artifactToMarkdown, type RenderableArtifact } from "../../portfolio/sections";

const FONT = () => path.join(process.cwd(), "node_modules", "dejavu-fonts-ttf", "ttf", "DejaVuSans.ttf");
const FONT_BOLD = () => path.join(process.cwd(), "node_modules", "dejavu-fonts-ttf", "ttf", "DejaVuSans-Bold.ttf");

export function renderMarkdown(a: RenderableArtifact, terms: string[]): Buffer {
  return Buffer.from(artifactToMarkdown(a, terms), "utf8");
}

export async function renderDocx(a: RenderableArtifact, terms: string[]): Promise<Buffer> {
  const { Document, Packer, Paragraph, HeadingLevel, TextRun } = await import("docx");
  const b = artifactBlocks(a, terms);
  const children = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(b.title)] })];
  for (const s of b.sections) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(s.heading)] }));
    for (const p of s.paragraphs) children.push(new Paragraph(s.bullets ? { bullet: { level: 0 }, children: [new TextRun(p)] } : { children: [new TextRun(p)], spacing: { after: 120 } }));
  }
  const doc = new Document({ creator: "CareerOS", title: b.title, sections: [{ children }] });
  return Buffer.from(await Packer.toBuffer(doc));
}

export async function renderPdf(a: RenderableArtifact, terms: string[]): Promise<Buffer> {
  const PDFDocument = (await import("pdfkit")).default;
  const b = artifactBlocks(a, terms);
  const doc = new PDFDocument({ size: "A4", margin: 56, font: FONT(), info: { Title: b.title, Creator: "CareerOS" } });
  doc.registerFont("body", FONT());
  doc.registerFont("bold", FONT_BOLD());
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.font("bold").fontSize(18).text(b.title);
  doc.moveDown(0.8);
  for (const s of b.sections) {
    doc.font("bold").fontSize(13).text(s.heading);
    doc.moveDown(0.3);
    doc.font("body").fontSize(10.5);
    for (const p of s.paragraphs) {
      doc.text(s.bullets ? `•  ${p}` : p, { lineGap: 2, indent: 0 });
      doc.moveDown(0.3);
    }
    doc.moveDown(0.5);
  }
  doc.end();
  return done;
}
