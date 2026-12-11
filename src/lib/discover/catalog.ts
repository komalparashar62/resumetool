import type { BoardToken } from "./types";

/**
 * Companies whose public job boards CareerOS can read directly (no key, no scraping).
 * Each code was checked against the live board API in December 2026. Boards move, so a code
 * can stop working; the search then reports that company as failed and carries on with the rest.
 */
export interface CatalogCompany {
  name: string;
  provider: BoardToken["provider"];
  token: string;
}

export interface CatalogGroup {
  id: string;
  label: string;
  companies: CatalogCompany[];
}

const gh = (name: string, token: string): CatalogCompany => ({ name, provider: "greenhouse", token });
const lv = (name: string, token: string): CatalogCompany => ({ name, provider: "lever", token });
const ab = (name: string, token: string): CatalogCompany => ({ name, provider: "ashby", token });

export const COMPANY_CATALOG: CatalogGroup[] = [
  {
    id: "india",
    label: "Hiring in India",
    companies: [gh("Groww", "groww"), lv("Meesho", "meesho"), lv("Paytm", "paytm"), lv("CRED", "cred"), lv("Zeta", "zeta"), lv("Mindtickle", "mindtickle"), lv("FamPay", "fampay"), ab("Atlan", "atlan"), ab("Sarvam AI", "sarvam"), gh("InMobi", "inmobi"), gh("Druva", "druva")],
  },
  {
    id: "ai",
    label: "AI",
    companies: [ab("OpenAI", "openai"), gh("Anthropic", "anthropic"), ab("Cohere", "cohere"), ab("Perplexity", "perplexity"), ab("ElevenLabs", "elevenlabs"), ab("Harvey", "harvey"), ab("Sierra", "sierra"), ab("Decagon", "decagon"), ab("Writer", "writer"), ab("Modal", "modal"), ab("Replit", "replit"), ab("Pinecone", "pinecone")],
  },
  {
    id: "fintech",
    label: "Fintech",
    companies: [gh("Stripe", "stripe"), gh("Coinbase", "coinbase"), gh("Robinhood", "robinhood"), gh("Affirm", "affirm"), gh("Brex", "brex"), gh("Chime", "chime"), gh("SoFi", "sofi"), gh("Monzo", "monzo"), ab("Ramp", "ramp"), gh("Toast", "toast")],
  },
  {
    id: "software",
    label: "Software & SaaS",
    companies: [ab("Notion", "notion"), ab("Linear", "linear"), gh("Figma", "figma"), gh("Asana", "asana"), gh("Intercom", "intercom"), gh("GitLab", "gitlab"), gh("Datadog", "datadog"), gh("MongoDB", "mongodb"), gh("Elastic", "elastic"), gh("Cloudflare", "cloudflare"), gh("Okta", "okta"), gh("Twilio", "twilio"), gh("Vercel", "vercel"), ab("Supabase", "supabase"), ab("PostHog", "posthog"), ab("Hex", "hex"), ab("1Password", "1password"), ab("Snyk", "snyk"), gh("Databricks", "databricks"), gh("Rubrik", "rubrik"), gh("Samsara", "samsara"), gh("Gusto", "gusto"), gh("Airtable", "airtable")],
  },
  {
    id: "consumer",
    label: "Consumer apps",
    companies: [gh("Airbnb", "airbnb"), gh("Reddit", "reddit"), gh("Pinterest", "pinterest"), gh("Discord", "discord"), gh("Duolingo", "duolingo"), gh("Dropbox", "dropbox"), gh("Lyft", "lyft"), gh("Instacart", "instacart"), gh("Deliveroo", "deliveroo")],
  },
];

export const CATALOG_BY_KEY = new Map(COMPANY_CATALOG.flatMap((g) => g.companies).map((c) => [`${c.provider}:${c.token}`, c]));

/** A readable name for a board code: the catalogue name, or the code itself in title case. */
export function boardName(t: BoardToken): string {
  return CATALOG_BY_KEY.get(`${t.provider}:${t.token}`)?.name ?? t.token.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
