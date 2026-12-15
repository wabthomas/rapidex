import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Client Supabase administrateur (clé service_role).
 * ⚠️ UNIQUEMENT côté serveur — jamais importé dans un composant client.
 * Contourne le RLS de façon contrôlée : toute écriture passe par les
 * services qui appliquent règles métier, permissions et audit.
 */
let cached: SupabaseClient | null = null;

export function createAdminClient() {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Variables Supabase manquantes (URL ou service_role key)");
  }
  cached = createSupabaseClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  return cached;
}
