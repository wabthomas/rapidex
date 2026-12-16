import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logAudit, requestMeta } from "@/lib/services/audit";
import { getAdminContext } from "@/lib/services/authz";
import { mapSocialAuthError } from "@/lib/services/auth-social";

/**
 * GET /auth/callback — retour OAuth (Google) → échange du code PKCE en
 * session, puis redirection selon le rôle. Voir docs/architecture.md §14.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const providerError = url.searchParams.get("error") ?? url.searchParams.get("error_code");

  // Refus côté fournisseur (ou provider non configuré) : retour au formulaire
  if (providerError || !code) {
    const target = new URL("/login", url.origin);
    target.searchParams.set(
      "error",
      providerError ?? mapSocialAuthError("missing code"),
    );
    return NextResponse.redirect(target);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    const target = new URL("/login", url.origin);
    target.searchParams.set("error", mapSocialAuthError(error));
    return NextResponse.redirect(target);
  }

  const meta = requestMeta(req);
  const adminCtx = await getAdminContext(data.user.id);
  await logAudit({
    actorId: data.user.id,
    actorRole: adminCtx?.roleCode ?? "USER",
    action: "auth.login",
    entityType: "users",
    entityId: data.user.id,
    data: { method: "google" },
    ip: meta.ip,
    userAgent: meta.userAgent,
  });

  const target = new URL(
    adminCtx?.isActive
      ? adminCtx.totpEnabled
        ? "/admin"
        : "/admin/settings?setup2fa=1"
      : "/dashboard",
    url.origin,
  );
  return NextResponse.redirect(target);
}
