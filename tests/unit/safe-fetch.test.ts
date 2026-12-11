import { describe, it, expect } from "vitest";
import { isPrivateAddress, assertPublicUrl } from "@/lib/search/safe-fetch";
import { canonicalizeUrl, contentHash } from "@/lib/util";
import { toStrictJsonSchema } from "@/lib/ai/jsonSchema";
import { z } from "zod";

describe("SSRF protection", () => {
  it("blocks private and reserved addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "172.20.0.1", "169.254.169.254", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "0.0.0.0"]) expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) expect(isPrivateAddress(ip)).toBe(false);
  });
  it("rejects non-http schemes, credentials and local hosts", async () => {
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(assertPublicUrl("http://localhost:3000")).rejects.toThrow();
    await expect(assertPublicUrl("http://user:pw@example.com")).rejects.toThrow();
    await expect(assertPublicUrl("http://169.254.169.254/latest")).rejects.toThrow();
  });
});

describe("utilities", () => {
  it("canonicalises URLs for dedup", () => {
    expect(canonicalizeUrl("https://www.Example.com/jobs/123/?utm_source=x&b=2&a=1#top")).toBe("https://example.com/jobs/123?a=1&b=2");
  });
  it("content hash ignores whitespace/case", () => {
    expect(contentHash("Hello  World\n")).toBe(contentHash("hello world"));
  });
  it("builds strict JSON schema for structured outputs", () => {
    const s = toStrictJsonSchema(z.object({ a: z.string().min(2), b: z.array(z.object({ c: z.number().nullable() })) }));
    expect(s.additionalProperties).toBe(false);
    expect(s.required).toEqual(["a", "b"]);
    expect(JSON.stringify(s)).not.toContain("minLength");
  });
});
