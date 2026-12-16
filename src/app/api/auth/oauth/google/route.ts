import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * GET /api/auth/oauth/google — initie la connexion Google (OAuth2 + PKCE).
 * Redirige vers Supabase puis Google ; le retour passe par /auth/callback.
 * Aucun secret côté application : les credentials vivent dans Supabase.
 */
export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback` },
  });

  if (error || !data.url) {
    const target = new URL("/login", origin);
    target.searchParams.set(
      "error",
      "La connexion Google n'est pas encore configurée sur la plateforme — contactez l'administrateur.",
    );
    return NextResponse.redirect(target);
  }
  return NextResponse.redirect(data.url);
}
