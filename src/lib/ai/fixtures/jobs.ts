/**
 * Deterministic TEST FIXTURES for the "jobs" area. Used only when CAREEROS_FIXTURE_AI=1 in test/e2e runs.
 * Output is clearly labelled as fixture data in the UI and must never be presented as real AI output.
 * Each handler receives the `fixtureInput` passed to runStructured()/runText() and returns schema-valid output.
 *
 * jd_extract: simple line heuristics over the pasted JD; every quote is a verbatim substring of the input.
 * jd_match:   term containment between requirement terms and the approved facts passed in (aliases only).
 */
import type { FixtureHandlers } from "./types";
import { containsTerm, normalizeTerm } from "../../scoring/keywords";
import { splitLocations } from "../../services/jobs/pure";

const INJECTION = /(ignore (all |any )?(previous|prior|above|earlier) instructions|disregard (the )?(system|previous)|system prompt|you are now|reveal (the )?(api key|secret)|<\/?untrusted)/i;
const BULLET = /^\s*(?:[-•*▪◦]|\d+[.)])\s+(.+?)\s*$/;
const KNOWN_TERMS = [
  "SQL", "Python", "Java", "JavaScript", "TypeScript", "React", "Node.js", "AWS", "GCP", "Azure", "Kubernetes", "Docker", "Terraform", "Tableau", "Power BI", "Excel",
  "Figma", "Jira", "Salesforce", "Go", "Rust", "C++", "Spark", "Airflow", "dbt", "Looker", "A/B testing", "Agile", "Scrum", "machine learning", "product management",
  "stakeholder management", "data analysis", "roadmapping", "user research", "English", "German", "French", "Spanish", "Dutch", "Hindi", "Arabic",
];
const TOOLS = new Set(["jira", "figma", "excel", "tableau", "power bi", "salesforce", "looker", "airflow", "dbt", "docker", "kubernetes", "terraform", "aws", "gcp", "azure"]);
const LANGUAGES = ["english", "german", "french", "spanish", "dutch", "hindi", "arabic", "mandarin", "japanese", "italian", "portuguese"];

type Cat = "skill" | "tool" | "experience" | "responsibility" | "qualification" | "language" | "location" | "work_authorisation" | "licence" | "domain" | "soft_skill" | "other";

function categoryOf(c: string, term: string): Cat {
  const l = c.toLowerCase();
  if (/authori[sz]ation|visa|right to work|sponsor|work permit/.test(l)) return "work_authorisation";
  if (/\blicen[cs]e\b|\blicensed\b/.test(l)) return "licence";
  if (/\d+\+?\s*(?:-\s*\d+\s*)?years?/.test(l)) return "experience";
  if (LANGUAGES.some((x) => new RegExp(`\\b${x}\\b`).test(l)) && /(fluent|fluency|native|proficien|speak|written|spoken|language|c1|c2|b2)/.test(l)) return "language";
  if (/(based in|located in|relocat|on-?site in|onsite in|commut|must live)/.test(l)) return "location";
  if (/(degree|bachelor|master|phd|mba|certif)/.test(l)) return "qualification";
  if (TOOLS.has(term.toLowerCase())) return "tool";
  if (/(communication|collaborat|leadership|team player|ownership|curious)/.test(l)) return "soft_skill";
  return "skill";
}

function termsOf(c: string, cat: Cat): string[] {
  if (cat === "experience") {
    const m = c.match(/\d+\+?\s*(?:-\s*\d+\s*)?years?[^.,;]*/i);
    if (m) return [m[0].trim().slice(0, 60)];
  }
  if (cat === "language") {
    const lang = LANGUAGES.find((x) => new RegExp(`\\b${x}\\b`, "i").test(c));
    if (lang) return [lang[0].toUpperCase() + lang.slice(1)];
  }
  const norm = normalizeTerm(c);
  const known = KNOWN_TERMS.filter((t) => containsTerm(norm, t)).slice(0, 3);
  if (known.length && cat !== "work_authorisation" && cat !== "location" && cat !== "qualification") return known;
  const stripped = c
    .replace(/^(you have|you are|must have|must be|required|requirement|strong|solid|proven|excellent|good|experience (with|in)|proficiency (in|with)|knowledge of|familiarity with|ability to|nice to have|bonus|ideally)[:\s,]+/i, "")
    .replace(/[.;:!]+$/, "");
  return [stripped.split(/\s+/).slice(0, 6).join(" ") || c.slice(0, 40)];
}

function extract(input: { text?: string }) {
  const text = String(input?.text ?? "");
  const lines = text.split("\n");
  let section: "none" | "req" | "pref" | "resp" = "none";
  let title: string | null = null;
  let employer: string | null = null;
  let locations: string[] = [];
  let compensation: string | null = null;
  let deadline: string | null = null;
  let visa: string | null = null;
  let industry: string | null = null;
  const responsibilities: string[] = [];
  const requirements: { quote: string; term: string; category: Cat; mandatory_state: "mandatory" | "preferred" | "unclear"; priority: "high" | "medium" | "low"; is_hard_condition: boolean; critical: boolean; rationale: string }[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || INJECTION.test(line)) continue;
    const kv = line.match(/^(job title|title|position|role|company|employer|locations?|salary|compensation|pay|deadline|apply by|closing date|industry)\s*:\s*(.+)$/i);
    if (kv) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (/title|position|role/.test(k)) title = v;
      else if (/company|employer/.test(k)) employer = v;
      else if (/location/.test(k)) locations = splitLocations(v);
      else if (/salary|compensation|pay/.test(k)) compensation = v;
      else if (/deadline|apply by|closing/.test(k)) deadline = v;
      else if (/industry/.test(k)) industry = v;
      continue;
    }
    const bullet = rawLine.match(BULLET);
    if (!bullet && line.length < 60) {
      const l = line.toLowerCase();
      const headingLike = /:$/.test(line) || line.split(/\s+/).length <= 5;
      let heading = headingLike;
      if (headingLike && /(nice to have|preferred|bonus|desirable|good to have|a plus)/.test(l)) section = "pref";
      else if (headingLike && /(requirements|qualifications|what you('ll)? (need|bring)|must have|you have|about you|who you are)/.test(l)) section = "req";
      else if (headingLike && /(responsibilities|what you('ll)? do|the role|duties|your impact)/.test(l)) section = "resp";
      else if (/:$/.test(line)) section = "none";
      else heading = false;
      if (heading && /:$/.test(line)) continue;
      if (heading && section !== "none") continue;
      if (!title) {
        title = line;
        continue;
      }
    }
    if (!title) title = line.slice(0, 120);
    if (/sponsor|visa|right to work|work authori[sz]ation/i.test(line) && !visa) visa = line.replace(BULLET, "$1");
    const content = bullet ? bullet[1] : line;
    if (section === "resp" && bullet) {
      responsibilities.push(content);
      continue;
    }
    const hasCue = /(required|must|essential|minimum|at least|experience|years|proficien|fluent|degree|authori[sz]|visa|sponsor|licen[cs]e|preferred|nice to have|bonus|knowledge of|familiar)/i.test(content);
    if (!(section === "req" || section === "pref" || (bullet && hasCue) || (hasCue && /(required|must|minimum|at least)/i.test(content)))) continue;
    const inlinePref = /(nice to have|preferred|a plus|bonus|ideally|desirable)/i.test(content);
    const inlineMand = /(must|required|essential|minimum|at least|mandatory)/i.test(content);
    const mandatory_state = inlinePref ? "preferred" : inlineMand || section === "req" ? "mandatory" : section === "pref" ? "preferred" : "unclear";
    const cat0 = categoryOf(content, "");
    for (const term of termsOf(content, cat0)) {
      const category = cat0 === "skill" ? categoryOf(content, term) : cat0;
      requirements.push({
        quote: content,
        term,
        category,
        mandatory_state,
        priority: mandatory_state === "mandatory" ? "high" : mandatory_state === "preferred" ? "low" : "medium",
        is_hard_condition: mandatory_state === "mandatory" && ["experience", "work_authorisation", "language", "licence", "location"].includes(category),
        critical: /(essential|non-negotiable|critical)/i.test(content),
        rationale: inlinePref || inlineMand ? `The text states this as ${mandatory_state}.` : section !== "none" ? `Listed in a ${section === "pref" ? "nice-to-have" : "requirements"} section.` : "Requirement-like statement without explicit framing.",
      });
    }
  }
  const work_model = /\bhybrid\b/i.test(text) ? "hybrid" : /\bremote\b/i.test(text) ? "remote" : /\bon-?site\b|in the office/i.test(text) ? "onsite" : "unknown";
  const language = /\b(und|wir|Sie|Erfahrung|Kenntnisse)\b/.test(text) ? "de" : /\b(nous|vous|expérience)\b/i.test(text) ? "fr" : "en";
  const seniority = title?.match(/\b(senior|sr\.?|junior|jr\.?|lead|principal|staff|head of|director|intern)\b/i)?.[1] ?? null;
  return {
    employer,
    title,
    locations,
    work_model,
    seniority,
    responsibilities,
    experience_required: requirements.find((r) => r.category === "experience")?.quote ?? null,
    skills: requirements.filter((r) => r.category === "skill").map((r) => r.term),
    tools: requirements.filter((r) => r.category === "tool").map((r) => r.term),
    industry,
    qualifications: requirements.filter((r) => r.category === "qualification").map((r) => r.quote),
    language,
    compensation,
    visa_sponsorship: visa,
    deadline,
    ambiguities: [] as string[],
    requirements,
  };
}

interface MatchInput {
  rawText: string;
  requirements: { alias: string; term: string; quote: string | null; category: string; mandatoryState: string; isHardCondition: boolean }[];
  facts: { alias: string; text: string }[];
  workAuthorisation: { country: string; status: string }[];
  languages: string[];
}

const RED_FLAG_PATTERNS: [RegExp, string, string][] = [
  [/\bunpaid\b/i, "Unpaid work mentioned", "The posting mentions unpaid work."],
  [/(work hard,? play hard|rockstar|ninja|wear many hats)/i, "Vague or inflated role language", "This phrasing often signals unclear scope or expectations."],
  [/(long hours|available 24\/7|weekends? as needed|unlimited overtime)/i, "Long or unbounded hours", "The posting signals working hours beyond a normal schedule."],
  [/(commission[- ]only)/i, "Commission-only pay", "Pay may depend entirely on commission."],
];

function match(input: MatchInput) {
  const facts = (input?.facts ?? []).map((f) => ({ ...f, norm: normalizeTerm(f.text) }));
  const strong = facts.filter((f) => !f.alias.startsWith("SK"));
  const skills = facts.filter((f) => f.alias.startsWith("SK"));
  const langs = (input?.languages ?? []).map((l) => l.toLowerCase());
  const matches = (input?.requirements ?? []).map((r) => {
    const ev = strong.filter((f) => containsTerm(f.norm, r.term)).map((f) => f.alias);
    const sk = skills.filter((f) => containsTerm(f.norm, r.term)).map((f) => f.alias);
    if (["work_authorisation", "location", "language"].includes(r.category)) return { requirement_id: r.alias, state: "unknown" as const, evidence_ids: [], rationale: "Personal circumstance; assessed under eligibility.", gap_type: null };
    if (ev.length) return { requirement_id: r.alias, state: "supported" as const, evidence_ids: ev.slice(0, 2), rationale: `Approved evidence mentions "${r.term}".`, gap_type: null };
    if (sk.length) return { requirement_id: r.alias, state: "partial" as const, evidence_ids: sk.slice(0, 1), rationale: `"${r.term}" is listed as a skill but no approved achievement documents it.`, gap_type: "missing_documentation" as const };
    if (r.category === "experience") return { requirement_id: r.alias, state: "unknown" as const, evidence_ids: [], rationale: "Years of experience cannot be verified from the facts provided.", gap_type: null };
    return { requirement_id: r.alias, state: "none" as const, evidence_ids: [], rationale: `No approved fact mentions "${r.term}".`, gap_type: "missing_skill" as const };
  });
  const eligibility = (input?.requirements ?? [])
    .filter((r) => r.isHardCondition)
    .map((r) => {
      const type = (["experience", "location", "work_authorisation", "language", "licence"].includes(r.category) ? r.category : "other") as "experience" | "location" | "work_authorisation" | "language" | "licence" | "other";
      let state: "meets" | "does_not_meet" | "unknown" | "not_applicable" = "unknown";
      let explanation = "Cannot be confirmed from the facts provided.";
      if (type === "work_authorisation") {
        const wa = input.workAuthorisation ?? [];
        const noSponsor = /(no|not|unable to|cannot|without)\s+(visa\s+)?sponsor/i.test(r.quote ?? "");
        if (!wa.length) explanation = "No self-reported work authorisation recorded; unknown is not a rejection.";
        else if (wa.some((w) => /(citizen|permanent|authori[sz]ed|right to work|settled|no sponsorship)/i.test(w.status))) {
          state = "meets";
          explanation = "Self-reported work authorisation indicates the user can work there.";
        } else if (noSponsor && wa.some((w) => /sponsor/i.test(w.status))) {
          state = "does_not_meet";
          explanation = "The posting states no sponsorship and the user self-reports needing sponsorship.";
        } else explanation = "Sponsorship status is unclear; unknown is not a rejection.";
      } else if (type === "language") {
        if (langs.some((l) => containsTerm(normalizeTerm(r.term), l) || containsTerm(normalizeTerm(l), r.term))) {
          state = "meets";
          explanation = "The language is listed in the user's languages.";
        }
      }
      return { requirement_id: r.alias, condition: r.quote ?? r.term, type, state, non_negotiable: r.mandatoryState === "mandatory", evidence_ids: [], explanation };
    });
  const raw = String(input?.rawText ?? "");
  const red_flags: { text: string; quote: string | null; kind: "explicit" | "interpretation"; explanation: string }[] = [];
  for (const [re, text, explanation] of RED_FLAG_PATTERNS) {
    const line = raw.split("\n").find((l) => re.test(l) && !INJECTION.test(l));
    if (line) red_flags.push({ text, quote: line.trim().replace(/^[-•*]\s+/, ""), kind: "explicit", explanation });
  }
  if (!/(salary|compensation|€|\$|£|₹|per annum|pay range)/i.test(raw)) red_flags.push({ text: "Compensation is not stated", quote: null, kind: "interpretation", explanation: "No pay information was found; ask before investing significant time." });
  const reqByAlias = new Map((input?.requirements ?? []).map((r) => [r.alias, r]));
  return {
    matches,
    eligibility,
    red_flags,
    strengths: matches.filter((m) => m.state === "supported").map((m) => `Evidence supports ${reqByAlias.get(m.requirement_id)?.term}`),
    gaps: matches.filter((m) => m.state === "none").map((m) => `No evidence for ${reqByAlias.get(m.requirement_id)?.term}`),
    unknowns: [] as string[],
  };
}

export const handlers: FixtureHandlers = {
  jd_extract: (input) => extract(input),
  jd_match: (input) => match(input),
};
