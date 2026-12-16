import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  TWOFA_SESSION_TTL_SECONDS,
  createTwofaSessionToken,
  verifyTwofaSessionToken,
} from "@/lib/services/twofa-session";

describe("session 2FA administrateur (cookie signé)", () => {
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  });

  afterEach(() => {
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  });

  it("accepte un jeton valide pour le bon administrateur jusqu'à expiration", () => {
    const now = 1_700_000_000_000;
    const token = createTwofaSessionToken("admin-1", now);
    expect(verifyTwofaSessionToken(token, "admin-1", now)).toBe(true);
    expect(
      verifyTwofaSessionToken(
        token,
        "admin-1",
        now + TWOFA_SESSION_TTL_SECONDS * 1000 - 1,
      ),
    ).toBe(true);
  });

  it("refuse un jeton expiré", () => {
    const now = 1_700_000_000_000;
    const token = createTwofaSessionToken("admin-1", now);
    expect(
      verifyTwofaSessionToken(token, "admin-1", now + TWOFA_SESSION_TTL_SECONDS * 1000 + 1),
    ).toBe(false);
  });

  it("refuse un jeton émis pour un autre administrateur", () => {
    const now = 1_700_000_000_000;
    const token = createTwofaSessionToken("admin-1", now);
    expect(verifyTwofaSessionToken(token, "admin-2", now)).toBe(false);
  });

  it("refuse un jeton falsifié ou mal formé", () => {
    const now = 1_700_000_000_000;
    const token = createTwofaSessionToken("admin-1", now);
    const tampered = token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA");
    expect(verifyTwofaSessionToken(tampered, "admin-1", now)).toBe(false);
    expect(verifyTwofaSessionToken("v1.bad", "admin-1", now)).toBe(false);
    expect(verifyTwofaSessionToken("", "admin-1", now)).toBe(false);
  });
});
