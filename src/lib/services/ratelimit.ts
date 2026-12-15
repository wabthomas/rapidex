import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Rate-limit applicatif sur les tentatives de connexion.
 * Seuil : 5 échecs / 15 minutes / identifiant → blocage temporaire.
 * (Supabase Auth applique en parallèle ses propres limites.)
 */

const MAX_FAILURES = 5;
const WINDOW_MINUTES = 15;

export async function isLoginBlocked(identifier: string): Promise<boolean> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("login_attempts")
    .select("id")
    .eq("identifier", identifier.toLowerCase())
    .eq("success", false)
    .gt("created_at", new Date(Date.now() - WINDOW_MINUTES * 60 * 1000).toISOString())
    .limit(MAX_FAILURES);
  if (error) {
    console.error("[ratelimit] lecture login_attempts :", error);
    return false; // ne bloque pas l'utilisateur en cas d'erreur interne
  }
  return (data?.length ?? 0) >= MAX_FAILURES;
}

export async function recordLoginAttempt(
  identifier: string,
  ip: string | null,
  success: boolean,
): Promise<void> {
  const supabase = createAdminClient();
  await supabase.from("login_attempts").insert({
    identifier: identifier.toLowerCase(),
    ip,
    success,
  });
}

/** Nettoyage périodique des anciennes tentatives (appelé par un job futur). */
export async function purgeOldLoginAttempts(): Promise<void> {
  const supabase = createAdminClient();
  await supabase
    .from("login_attempts")
    .delete()
    .lt("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());
}
