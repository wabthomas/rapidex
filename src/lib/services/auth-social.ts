import { toE164 } from "@/lib/services/whatsapp";

/**
 * Helpers purs de la connexion sociale (Google + WhatsApp) — docs §14.
 * Aucun secret, aucun accès réseau : testables unitairement.
 */

/** Normalise un numéro saisi en E.164 (réutilise la règle WhatsApp). */
export function normalizeAuthPhone(input: string): string | null {
  return toE164(input);
}

/** Masque un numéro pour l'affichage : +250781234567 → +2507…4567. */
export function maskPhone(e164: string): string {
  if (e164.length <= 7) return e164;
  return `${e164.slice(0, 5)}…${e164.slice(-4)}`;
}

/**
 * Traduit une erreur Supabase/OTP en message FR exploitable sur le formulaire.
 * Tout ce qui n'est pas reconnu tombe sur un message générique (jamais de
 * fuite de détail technique vers le navigateur).
 */
export function mapSocialAuthError(err: unknown): string {
  const raw =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
        ? String((err as { message: unknown }).message ?? "")
        : "";
  const code =
    err && typeof err === "object" && "code" in err
      ? String((err as { code: unknown }).code ?? "")
      : "";
  const m = `${code} ${raw}`.toLowerCase();

  if (m.includes("provider") && m.includes("not enabled")) {
    return "Cette connexion n'est pas encore configurée sur la plateforme — contactez l'administrateur.";
  }
  if (m.includes("phone") && m.includes("not enabled")) {
    return "La connexion WhatsApp n'est pas encore configurée — contactez l'administrateur.";
  }
  if (m.includes("sms") && (m.includes("not configured") || m.includes("provider"))) {
    return "Le service d'envoi WhatsApp/SMS n'est pas configuré — contactez l'administrateur.";
  }
  if (m.includes("rate limit") || m.includes("sms send rate limit") || m.includes("over_sms_send_rate")) {
    return "Trop de demandes de code — réessayez dans quelques minutes.";
  }
  if (
    m.includes("otp") &&
    (m.includes("expired") || m.includes("invalid") || m.includes("not found"))
  ) {
    return "Code incorrect ou expiré — demandez un nouveau code.";
  }
  if (m.includes("user not found")) {
    return "Aucun compte associé — créez d'abord un compte.";
  }
  if (m.includes("already registered") || m.includes("already exists")) {
    return "Un compte existe déjà pour ce numéro — connectez-vous.";
  }
  if (m.includes("fetch") || m.includes("network") || m.includes("timeout")) {
    return "Service d'authentification injoignable — réessayez.";
  }
  return "Connexion impossible — vérifiez vos informations et réessayez.";
}
