/**
 * Contact search suggestions: links to searches the user opens themselves. Built only from the company name
 * and role keywords — never personal identifiers — and never invented people or contact details.
 */
import { roleCore } from "./checks";

export interface SearchLink {
  label: string;
  url: string;
  description: string;
}

const STOP = new Set(["senior", "sr", "junior", "jr", "lead", "principal", "staff", "associate", "head", "of", "the", "and", "i", "ii", "iii", "iv", "remote", "hybrid"]);

/** Role keywords for searching, without seniority words. */
export function roleKeywords(title: string | null | undefined): string {
  if (!title) return "";
  const words = roleCore(title)
    .replace(/[^\p{L}\p{N}\s/&+-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w.toLowerCase()));
  return words.slice(0, 4).join(" ");
}

export function contactSearchLinks(company: string | null | undefined, title: string | null | undefined): SearchLink[] {
  const c = (company ?? "").trim();
  if (!c) return [];
  const kw = roleKeywords(title);
  const enc = encodeURIComponent;
  const links: SearchLink[] = [
    {
      label: `LinkedIn people search: ${c}${kw ? ` ${kw}` : ""}`,
      url: `https://www.linkedin.com/search/results/people/?keywords=${enc(`${c} ${kw}`.trim())}`,
      description: "Opens LinkedIn's own people search (sign-in required). You choose whom, if anyone, to contact.",
    },
    {
      label: `LinkedIn people search: ${c} recruiter`,
      url: `https://www.linkedin.com/search/results/people/?keywords=${enc(`${c} recruiter`)}`,
      description: "Search for recruiters or talent partners at the company.",
    },
    {
      label: `Web search: ${c} ${kw ? `${kw} ` : ""}hiring manager`,
      url: `https://duckduckgo.com/?q=${enc(`"${c}" ${kw} hiring manager`.replace(/\s+/g, " ").trim())}`,
      description: "General web search. Verify anything you find on the company's own pages.",
    },
  ];
  return links;
}
