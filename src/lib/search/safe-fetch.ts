import "server-only";
import dns from "node:dns/promises";
import net from "node:net";
import { AppError } from "../errors";

export interface SafeFetchResult {
  finalUrl: string;
  status: number;
  contentType: string;
  body: Buffer;
  text: string;
}

function ipv4ToInt(ip: string) {
  return ip.split(".").reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
}
const V4_BLOCKS: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4], ["255.255.255.255", 32],
];

/** True if the address is loopback, private, link-local, multicast, reserved or otherwise not public. */
export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKS.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === "::" || l === "::1") return true;
    if (l.startsWith("::ffff:")) return isPrivateAddress(l.slice(7));
    if (/^f[cd]/.test(l) || /^fe[89ab]/.test(l) || l.startsWith("ff") || l.startsWith("2001:db8") || l.startsWith("64:ff9b")) return true;
    return false;
  }
  return true;
}

/** Validate URL scheme/host and resolve DNS; reject anything that is not a public address. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new AppError("invalid_url", "That does not look like a valid URL", 400);
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new AppError("invalid_url", "Only http(s) URLs can be fetched", 400);
  if (u.username || u.password) throw new AppError("invalid_url", "URLs with credentials are not allowed", 400);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw new AppError("blocked_url", "Internal or local addresses cannot be fetched", 400);
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new AppError("blocked_url", "Private network addresses cannot be fetched", 400);
    return u;
  }
  if (process.env.CAREEROS_SKIP_DNS_CHECK === "1") return u; // only for proxied test environments
  let addrs: { address: string }[];
  try {
    addrs = await dns.lookup(host, { all: true });
  } catch {
    throw new AppError("fetch_failed", `Could not resolve ${host}`, 502);
  }
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new AppError("blocked_url", "This host resolves to a private network address and cannot be fetched", 400);
  return u;
}

/**
 * Fetch a public URL safely: http(s) only, public addresses only (checked on every redirect hop),
 * bounded redirects, timeout and size limit. Never sends cookies or credentials.
 */
export async function safeFetch(raw: string, opts: { maxBytes?: number; timeoutMs?: number; maxRedirects?: number; accept?: string } = {}): Promise<SafeFetchResult> {
  const maxBytes = opts.maxBytes ?? 3 * 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 5;
  let url = (await assertPublicUrl(raw)).toString();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
        headers: { "User-Agent": "CareerOS/1.0 (personal job-search assistant)", Accept: opts.accept ?? "text/html,application/xhtml+xml,application/json;q=0.9,text/plain;q=0.8,*/*;q=0.5" },
      });
    } catch (e) {
      throw new AppError("fetch_failed", `Could not fetch the page (${(e as Error).name === "TimeoutError" ? "timed out" : "network error"})`, 502);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = (await assertPublicUrl(new URL(res.headers.get("location")!, url).toString())).toString();
      continue;
    }
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new AppError("fetch_too_large", "The page is too large to import", 413);
        }
        chunks.push(value);
      }
    }
    const body = Buffer.concat(chunks);
    return { finalUrl: url, status: res.status, contentType: res.headers.get("content-type") ?? "", body, text: body.toString("utf8") };
  }
  throw new AppError("fetch_failed", "Too many redirects", 502);
}
