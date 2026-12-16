/**
 * Session 2FA administrateur — jeton signé (HMAC-SHA256), stocké dans un
 * cookie HttpOnly. Après une vérification TOTP réussie, les mutations
 * admin suivantes n'exigent plus de ressaisir un code pendant la durée
 * de la session (fenêtre glissante de 30 minutes).
 *
 * Le jeton est lié à l'identifiant admin et n'est valable que tant que
 * la session Supabase (Authentification) reste active côté serveur.
 */

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const TWOFA_SESSION_COOKIE = "mgx_2fa";
export const TWOFA_SESSION_TTL_SECONDS = 30 * 60;

function getKey(): Buffer {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("SUPABASE_SERVICE_ROLE_KEY manquante");
  return createHash("sha256").update(`mgx:2fa-session:${secret}`).digest();
}

function sign(payload: string): string {
  return createHmac("sha256", getKey()).update(payload).digest("base64url");
}

/** Crée un jeton de session 2FA pour un administrateur. */
export function createTwofaSessionToken(adminId: string, nowMs: number = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ a: adminId, e: nowMs + TWOFA_SESSION_TTL_SECONDS * 1000 }),
    "utf8",
  ).toString("base64url");
  return `v1.${payload}.${sign(payload)}`;
}

/** Vérifie forme, signature, propriétaire et expiration d'un jeton. */
export function verifyTwofaSessionToken(
  token: string,
  adminId: string,
  nowMs: number = Date.now(),
): boolean {
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const [, payload, signature] = parts;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      a?: unknown;
      e?: unknown;
    };
    return data.a === adminId && typeof data.e === "number" && data.e > nowMs;
  } catch {
    return false;
  }
}
