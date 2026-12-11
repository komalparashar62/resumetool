/**
 * Deterministic TEST FIXTURES for the "profile" area. Used only when CAREEROS_FIXTURE_AI=1 in test/e2e runs.
 * Output is clearly labelled as fixture data in the UI and must never be presented as real AI output.
 * Each handler receives the `fixtureInput` passed to runStructured()/runText() and returns schema-valid output.
 */
import type { FixtureHandlers } from "./types";

const DATE = String.raw`\d{4}(?:-\d{2})?`;
const EXP_RE = new RegExp(String.raw`^(.+?) at (.+?),\s*(${DATE})\s*(?:-|–|to)\s*(${DATE}|Present|Current)\s*$`, "i");
const EDU_RE = /^Education:\s*(.+?),\s*(.+?)(?:,\s*(\d{4})\s*(?:-|–)\s*(\d{4}))?\s*$/i;
const CERT_RE = /^Certification:\s*(.+?)(?:,\s*(.+?))?(?:,\s*(\d{4}))?\s*$/i;
const PROJ_RE = /^Project:\s*(.+?)(?:\s+[—-]\s+(.+))?$/i;

/**
 * profile_extract fixture: a small line-based parser for the simple resume format used in tests:
 *   "<Title> at <Employer>, 2019-01 – Present", "- achievement bullet", "Skills: a, b",
 *   "Education: Degree, Institution, 2010 – 2014", "Certification: Name, Issuer, 2020", "Project: Name — problem".
 * Every source_quote is copied verbatim from the input line.
 */
function profileExtract(input: { text: string }) {
  const lines = String(input?.text ?? "")
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out = {
    personal: { full_name: null as string | null, headline: null as string | null, email: null as string | null, phone: null as string | null, city: null, country: null, links: [] as { label: string; url: string }[] },
    experiences: [] as any[],
    education: [] as any[],
    certifications: [] as any[],
    skills: [] as any[],
    projects: [] as any[],
    achievements: [] as any[],
    missing_fields: [] as string[],
  };
  if (lines[0] && !/\d/.test(lines[0]) && lines[0].split(/\s+/).length <= 5 && !lines[0].includes(":")) out.personal.full_name = lines[0];
  let lastEmployer: string | null = null;
  let lastProject: string | null = null;
  for (const line of lines) {
    const email = /[\w.+-]+@[\w-]+\.[\w.]+/.exec(line);
    if (email && !out.personal.email) out.personal.email = email[0];
    let m: RegExpExecArray | null;
    if ((m = EXP_RE.exec(line))) {
      const current = /present|current/i.test(m[4]);
      out.experiences.push({ employer: m[2].trim(), title: m[1].trim(), employment_type: null, location: null, start_date: m[3], end_date: current ? null : m[4], is_current: current, description: null, source_quote: line, confidence: 0.9, uncertain_fields: ["employment_type"] });
      lastEmployer = m[2].trim();
      lastProject = null;
    } else if ((m = EDU_RE.exec(line))) {
      out.education.push({ institution: m[2].trim(), degree: m[1].trim(), field: null, start_date: m[3] ?? null, end_date: m[4] ?? null, grade: null, source_quote: line, confidence: 0.85, uncertain_fields: m[3] ? [] : ["start_date", "end_date"] });
    } else if ((m = CERT_RE.exec(line))) {
      out.certifications.push({ name: m[1].trim(), issuer: m[2]?.trim() ?? null, issued_date: m[3] ?? null, expiry_date: null, credential_url: null, source_quote: line, confidence: 0.85, uncertain_fields: [] });
    } else if ((m = PROJ_RE.exec(line))) {
      out.projects.push({ name: m[1].trim(), employer: lastEmployer, business_problem: m[2]?.trim() ?? null, context_domain: null, personal_role: null, outcome: null, start_date: null, end_date: null, skill_names: [], source_quote: line, confidence: 0.7, uncertain_fields: ["start_date", "end_date"] });
      lastProject = m[1].trim();
    } else if (/^skills:/i.test(line)) {
      for (const s of line.replace(/^skills:/i, "").split(/[,;]/)) {
        const name = s.trim();
        if (name) out.skills.push({ name, category: null, source_quote: name, confidence: 0.8, uncertain_fields: ["category"] });
      }
    } else if (/^[-•*]\s+/.test(line)) {
      const claim = line.replace(/^[-•*]\s+/, "");
      const metric = /(\d+(?:\.\d+)?)\s?(%|percent)/i.exec(claim);
      out.achievements.push({
        claim,
        employer: lastProject ? null : lastEmployer,
        project: lastProject,
        metric_name: metric ? "improvement" : null,
        metric_value: metric ? metric[1] : null,
        metric_unit: metric ? "%" : null,
        timeframe: null,
        baseline: null,
        contribution: /\b(team|we)\b/i.test(claim) ? "team" : "unknown",
        source_quote: line,
        confidence: metric ? 0.75 : 0.85,
        uncertain_fields: metric ? ["baseline"] : [],
      });
    }
  }
  if (!out.education.length) out.missing_fields.push("education");
  if (!out.experiences.length) out.missing_fields.push("work experience");
  if (out.experiences.some((e) => !e.start_date)) out.missing_fields.push("dates for some roles");
  return out;
}

const FOCUS_TEMPLATES: Record<string, string> = {
  ownership: "Which parts did you personally own, and which were owned by others on the team?",
  scope: "How large was the scope — which users, systems, teams or regions were involved?",
  outcome: "What changed as a result of your work? Describe the outcome as you observed it.",
  baseline: "What was the situation or number before your work started (the baseline)?",
  challenge: "What was the hardest problem you faced, and how did you handle it?",
  skill: "Have you used this skill or tool in your own work? If so, where and how?",
};

/** mining_questions fixture: one templated question per focus. Always identical for the same input (to test dedupe). */
function miningQuestions(input: { targetLabel: string; focuses: string[] }) {
  return {
    questions: (input?.focuses ?? []).map((focus) => ({ focus, topic: focus, question: `${input.targetLabel} — ${FOCUS_TEMPLATES[focus] ?? "Tell me more."}` })),
  };
}

/**
 * mining_phrasing fixture. Deliberately includes an invented percentage, user count and a launch claim so
 * tests can verify the deterministic guards strip them. Gap type: "never/no experience" → missing_skill.
 */
function miningPhrasing(input: { question: string; answer: string }) {
  const answer = String(input?.answer ?? "");
  const lacks = /\b(never|no experience|haven'?t|have not|did not|didn'?t)\b/i.test(answer);
  if (lacks) return { suggested_phrasing: null, gap_type: "missing_skill", rationale: "The answer indicates no hands-on experience.", contribution: "unknown", metric: null };
  const firstSentence = answer.split(/(?<=[.!?])\s+/)[0].replace(/[.!?]+$/, "");
  return {
    suggested_phrasing: `${firstSentence.charAt(0).toUpperCase()}${firstSentence.slice(1)}, improving efficiency by 40%. Launched to 10,000 users.`,
    gap_type: "missing_documentation",
    rationale: "Experience described; supporting data may need documentation.",
    contribution: /\b(we|team)\b/i.test(answer) ? "team" : /\bI\b/.test(answer) ? "individual" : "unknown",
    metric: { name: "efficiency", value: "40", unit: "%", timeframe: null, baseline: null },
  };
}

/** story_draft fixture: always proposes an invented "25%" result so tests verify the code nulls/strips it. */
function storyDraft(input: { evidence: { alias: string; claim: string; metricValue: string | null; metricUnit: string | null }[] }) {
  const ev = input?.evidence ?? [];
  const first = ev[0];
  const withMetric = ev.find((e) => e.metricValue);
  return {
    title: first ? `Story: ${first.claim.slice(0, 60)}` : "Story",
    situation: "The team faced a recurring operational problem.",
    task: first ? `Address: ${first.claim}` : null,
    action: ev.map((e) => e.claim).join("; ") || null,
    result: withMetric ? `Achieved ${withMetric.metricValue}${withMetric.metricUnit ?? ""} as recorded, and a further 25% gain.` : "Improved efficiency by 25%.",
    tags: ["delivery"],
    potential_questions: ["Tell me about a time you solved a difficult problem."],
    evidence_ids: ev.map((e) => e.alias),
  };
}

export const handlers: FixtureHandlers = {
  profile_extract: profileExtract,
  mining_questions: miningQuestions,
  mining_phrasing: miningPhrasing,
  story_draft: storyDraft,
};
