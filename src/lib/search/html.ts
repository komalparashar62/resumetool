import { parse } from "node-html-parser";

export interface ExtractedPage {
  title: string | null;
  text: string;
  publishedAt: string | null;
  siteName: string | null;
  jobPosting: Record<string, unknown> | null; // schema.org JobPosting JSON-LD if present
  loginWall: boolean;
}

const BLOCK_TAGS = new Set(["p", "div", "li", "br", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "section", "article", "ul", "ol", "header", "footer", "dd", "dt"]);

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

/** Convert an HTML fragment to readable plain text with line breaks for block elements. */
export function htmlToText(html: string): string {
  const root = parse(html, { comment: false });
  root.querySelectorAll("script,style,noscript,svg,iframe,template").forEach((n) => n.remove());
  const out: string[] = [];
  const walk = (node: any) => {
    if (node.nodeType === 3) {
      out.push(node.rawText);
      return;
    }
    const tag = (node.rawTagName || "").toLowerCase();
    if (tag === "li") out.push("\n• ");
    else if (BLOCK_TAGS.has(tag)) out.push("\n");
    for (const c of node.childNodes) walk(c);
    if (BLOCK_TAGS.has(tag)) out.push("\n");
  };
  walk(root);
  return decodeEntities(out.join(""))
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function findJobPosting(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = findJobPosting(n);
      if (r) return r;
    }
    return null;
  }
  const o = node as Record<string, unknown>;
  const t = o["@type"];
  if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) return o;
  if (o["@graph"]) return findJobPosting(o["@graph"]);
  return null;
}

export function extractPage(html: string): ExtractedPage {
  const root = parse(html, { comment: false });
  const meta = (sel: string) => root.querySelector(sel)?.getAttribute("content") ?? null;
  let jobPosting: Record<string, unknown> | null = null;
  for (const s of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      jobPosting = findJobPosting(JSON.parse(s.text));
      if (jobPosting) break;
    } catch {}
  }
  const mainEl = root.querySelector("main") ?? root.querySelector("article") ?? root.querySelector("body") ?? root;
  mainEl.querySelectorAll("nav,header,footer,aside,form").forEach((n) => n.remove());
  const text = htmlToText(mainEl.toString());
  const title = meta('meta[property="og:title"]') ?? root.querySelector("title")?.text?.trim() ?? null;
  const lower = text.toLowerCase();
  const loginWall = text.length < 600 && /(sign in|log in|login|create an account|join to view|subscribe to continue)/.test(lower);
  return {
    title: title ? decodeEntities(title) : null,
    text,
    publishedAt: meta('meta[property="article:published_time"]') ?? meta('meta[name="date"]') ?? (jobPosting?.datePosted as string) ?? null,
    siteName: meta('meta[property="og:site_name"]'),
    jobPosting,
    loginWall,
  };
}
