import { describe, it, expect } from "vitest";
import { maskPhone, mapSocialAuthError, normalizeAuthPhone } from "@/lib/services/auth-social";

describe("normalizeAuthPhone", () => {
  it("normalise les formats locaux rwandais en E.164", () => {
    expect(normalizeAuthPhone("0781234567")).toBe("+250781234567");
    expect(normalizeAuthPhone("+250 781 234 567")).toBe("+250781234567");
    expect(normalizeAuthPhone("0781 234 567")).toBe("+250781234567");
  });

  it("conserve les numéros internationaux valides", () => {
    expect(normalizeAuthPhone("+33612345678")).toBe("+33612345678");
  });

  it("rejette les numéros incomplets", () => {
    expect(normalizeAuthPhone("123")).toBeNull();
    expect(normalizeAuthPhone("")).toBeNull();
  });
});

describe("maskPhone", () => {
  it("masque le milieu du numéro pour l'affichage", () => {
    expect(maskPhone("+250781234567")).toBe("+2507…4567");
    expect(maskPhone("+250781234567")).not.toContain("8123");
  });

  it("ne tronque pas les chaînes trop courtes", () => {
    expect(maskPhone("+123")).toBe("+123");
  });
});

describe("mapSocialAuthError", () => {
  it("traduit les erreurs de provider non configuré", () => {
    expect(
      mapSocialAuthError({ code: "provider_disabled", message: "Provider is not enabled" }),
    ).toContain("pas encore configurée");
    expect(
      mapSocialAuthError({ message: "Phone sign-in is not enabled" }),
    ).toContain("WhatsApp");
  });

  it("traduit les erreurs de code OTP", () => {
    expect(mapSocialAuthError({ code: "otp_expired", message: "OTP has expired" })).toContain(
      "expiré",
    );
    expect(
      mapSocialAuthError({ code: "otp_not_found", message: "OTP not found" }),
    ).toContain("nouveau code");
  });

  it("traduit les rate-limits et les erreurs réseau", () => {
    expect(mapSocialAuthError({ message: "SMS send rate limit exceeded" })).toContain(
      "Trop de demandes",
    );
    expect(mapSocialAuthError(new TypeError("fetch failed"))).toContain("injoignable");
  });

  it("retombe sur un message générique (aucun détail technique)", () => {
    const out = mapSocialAuthError({ message: "some internal stack trace XYZ" });
    expect(out).toBe("Connexion impossible — vérifiez vos informations et réessayez.");
    expect(out).not.toContain("XYZ");
    expect(mapSocialAuthError(null)).toContain("Connexion impossible");
  });
});
