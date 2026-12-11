/**
 * Live provider smoke tests. These make REAL network calls with YOUR credentials and may cost a few cents.
 * Each check is skipped (and reported as skipped) when its credentials are missing.
 * Usage: npm run test:live
 * Sends only neutral test text — never personal data.
 */
import "./load-env";
import Anthropic from "@anthropic-ai/sdk";

type Result = { name: string; status: "passed" | "failed" | "skipped"; detail: string };
const results: Result[] = [];

async function check(name: string, needs: string[], fn: () => Promise<string>) {
  const missing = needs.filter((k) => !process.env[k]);
  if (missing.length) {
    results.push({ name, status: "skipped", detail: `missing ${missing.join(", ")}` });
    return;
  }
  try {
    results.push({ name, status: "passed", detail: await fn() });
  } catch (e) {
    results.push({ name, status: "failed", detail: e instanceof Error ? e.message : String(e) });
  }
}

async function main() {
  await check("Anthropic structured output", ["ANTHROPIC_API_KEY"], async () => {
    const client = new Anthropic();
    const model = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
    const msg = await client.messages.create({
      model,
      max_tokens: 200,
      messages: [{ role: "user", content: 'Reply with JSON only: {"ok": true, "word": "<any short word>"}' }],
    });
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    return `${model} answered (${msg.usage.input_tokens} in / ${msg.usage.output_tokens} out tokens)`;
  });

  await check("OpenAI chat completion", ["OPENAI_API_KEY"], async () => {
    const res = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.OPENAI_MODEL || "gpt-5", messages: [{ role: "user", content: "Say OK." }] }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return "responded";
  });

  await check("Tavily search", ["TAVILY_API_KEY"], async () => {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
      body: JSON.stringify({ query: "product management best practices", max_results: 3 }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { results?: unknown[] };
    return `${j.results?.length ?? 0} results`;
  });

  await check("Brave search", ["BRAVE_SEARCH_API_KEY"], async () => {
    const res = await fetch("https://api.search.brave.com/res/v1/web/search?q=product%20management&count=3", {
      headers: { Accept: "application/json", "X-Subscription-Token": process.env.BRAVE_SEARCH_API_KEY! },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { web?: { results?: unknown[] } };
    return `${j.web?.results?.length ?? 0} results`;
  });

  await check("Adzuna job search", ["ADZUNA_APP_ID", "ADZUNA_APP_KEY"], async () => {
    const u = new URL("https://api.adzuna.com/v1/api/jobs/gb/search/1");
    u.searchParams.set("app_id", process.env.ADZUNA_APP_ID!);
    u.searchParams.set("app_key", process.env.ADZUNA_APP_KEY!);
    u.searchParams.set("what", "product manager");
    u.searchParams.set("results_per_page", "3");
    const res = await fetch(u);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { results?: unknown[] };
    return `${j.results?.length ?? 0} results`;
  });

  await check("FX rates (Frankfurter / ECB, no key)", [], async () => {
    const res = await fetch("https://api.frankfurter.app/latest?from=EUR&to=USD");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { date: string; rates: Record<string, number> };
    return `EUR→USD ${j.rates.USD} on ${j.date}`;
  });

  await check("Google OAuth config present", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], async () => "credentials present — complete the consent flow in Settings → Integrations to test fully");
  await check("SMTP config present", ["SMTP_HOST"], async () => "host configured — use Settings → Integrations → Send test email to verify delivery");

  const pad = Math.max(...results.map((r) => r.name.length));
  for (const r of results) console.log(`${r.status.toUpperCase().padEnd(8)} ${r.name.padEnd(pad)}  ${r.detail}`);
  const failed = results.filter((r) => r.status === "failed").length;
  console.log(`\n${results.filter((r) => r.status === "passed").length} passed, ${failed} failed, ${results.filter((r) => r.status === "skipped").length} skipped`);
  process.exit(failed ? 1 : 0);
}
main();
