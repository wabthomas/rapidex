import { describe, it, expect } from "vitest";
import { generateTotpSecret, generateTotp, verifyTotp, otpauthUri } from "@/lib/services/totp";

describe("TOTP (RFC 6238) — 2FA administrateurs", () => {
  it("génère un secret base32 de 20 octets (32 caractères)", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(generateTotpSecret()).not.toBe(secret);
  });

  it("produit un code à 6 chiffres", () => {
    const secret = generateTotpSecret();
    expect(generateTotp(secret)).toMatch(/^\d{6}$/);
  });

  it("vérifie le code courant", () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    expect(verifyTotp(secret, generateTotp(secret, now), now)).toBe(true);
  });

  it("accepte une dérive d'horloge d'un pas (±30 s)", () => {
    const secret = generateTotpSecret();
    // aligné sur une frontière de pas (30 s) pour un résultat déterministe
    const step = 30_000;
    const aligned = Math.floor(1_700_000_000_000 / step) * step;
    const code = generateTotp(secret, aligned + 5_000);
    expect(verifyTotp(secret, code, aligned + 25_000)).toBe(true); // même pas
    expect(verifyTotp(secret, code, aligned + 35_000)).toBe(true); // pas suivant (fenêtre +1)
    expect(verifyTotp(secret, code, aligned - 25_000)).toBe(true); // pas précédent (fenêtre -1)
    expect(verifyTotp(secret, code, aligned + 65_000)).toBe(false); // hors fenêtre (pas +2)
  });

  it("rejette un code erroné", () => {
    const secret = generateTotpSecret();
    const now = Date.now();
    const code = generateTotp(secret, now);
    const wrong = code === "000000" ? "111111" : "000000";
    expect(verifyTotp(secret, wrong, now)).toBe(false);
  });

  it("rejette un code hors format", () => {
    const secret = generateTotpSecret();
    expect(verifyTotp(secret, "12345")).toBe(false);
    expect(verifyTotp(secret, "abcdef")).toBe(false);
    expect(verifyTotp(secret, "")).toBe(false);
  });

  it("deux secrets différents produisent des codes différents (quasi toujours)", () => {
    const now = Date.now();
    const a = generateTotp(generateTotpSecret(), now);
    const b = generateTotp(generateTotpSecret(), now);
    // ~1 chance sur 10^6 d'égalité — acceptable pour le test
    expect(a).not.toBe(b);
  });

  it("l'URI otpauth contient les paramètres attendus", () => {
    const secret = generateTotpSecret();
    const uri = otpauthUri(secret, "admin@mg-exchange.example");
    expect(uri).toContain("otpauth://totp/");
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain("MG-Exchange");
    expect(uri).toContain("period=30");
  });
});
