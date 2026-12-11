import { describe, it, expect } from "vitest";
import { createTestUser, actAs, callRoute } from "../helpers";
import { GET as health } from "@/app/api/health/route";
import { userForToken } from "@/lib/auth";
import { encrypt, decrypt, hashPassword, verifyPassword } from "@/lib/crypto";

describe("foundation", () => {
  it("health endpoint reports migrations applied", async () => {
    const r = await callRoute(health as any);
    expect(r.status).toBe(200);
    expect(r.data.database).toBe("ok");
    expect(r.data.migrationsApplied).toBeGreaterThan(0);
  });
  it("sessions resolve to the right user and reject garbage", () => {
    const { user, token } = createTestUser();
    expect(userForToken(token)?.id).toBe(user.id);
    expect(userForToken("nope")).toBeNull();
    actAs(null);
  });
  it("encrypts secrets and hashes passwords", () => {
    const c = encrypt("sk-secret");
    expect(c).not.toContain("sk-secret");
    expect(decrypt(c)).toBe("sk-secret");
    const h = hashPassword("long-password-123");
    expect(verifyPassword("long-password-123", h)).toBe(true);
    expect(verifyPassword("wrong", h)).toBe(false);
  });
});
