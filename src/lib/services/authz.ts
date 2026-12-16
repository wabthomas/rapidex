import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { forbidden, notFound, unauthorized } from "@/lib/services/errors";
import { verifyTotp } from "@/lib/services/totp";
import { decryptSecret } from "@/lib/services/secret-box";
import {
  TWOFA_SESSION_COOKIE,
  TWOFA_SESSION_TTL_SECONDS,
  createTwofaSessionToken,
  verifyTwofaSessionToken,
} from "@/lib/services/twofa-session";
import type { Actor, AdminContext } from "@/lib/types/db";

export type { AdminContext };

/** Charge le contexte admin (rôle + permissions) pour un uid auth. */
export async function getAdminContext(authUserId: string): Promise<AdminContext | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("admin_users")
    .select(
      "id, auth_user_id, full_name, is_active, totp_enabled, roles!inner(code, name, role_permissions(permission_id, permissions!inner(code)))",
    )
    .eq("auth_user_id", authUserId)
    .maybeSingle();
  if (error) throw notFound("Contexte administrateur introuvable");
  if (!data) return null;

  const role = (data.roles as unknown as {
    code: string;
    name: string;
    role_permissions: { permissions: { code: string } }[];
  }) ?? null;
  if (!role) return null;

  const permissions = new Set(role.role_permissions.map((rp) => rp.permissions.code));
  return {
    adminId: data.id,
    authUserId: data.auth_user_id,
    fullName: data.full_name,
    roleCode: role.code,
    roleName: role.name,
    permissions,
    totpEnabled: data.totp_enabled,
    isActive: data.is_active,
  };
}

export function hasPermission(ctx: AdminContext, code: string): boolean {
  return ctx.permissions.has(code);
}

export function assertPermission(ctx: AdminContext, code: string): void {
  if (!hasPermission(ctx, code)) {
    throw forbidden(`Permission refusée : ${code}`);
  }
}

/**
 * Résout l'acteur de la requête : utilisateur connecté (USER) et,
 * le cas échéant, son contexte administrateur.
 */
export async function resolveActor(): Promise<Actor> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw unauthorized();

  const admin = await getAdminContext(user.id);
  if (admin && admin.isActive) {
    return {
      id: user.id,
      role: admin.roleCode === "SUPERVISOR" ? "SUPERVISOR" : admin.roleCode === "OPERATOR" ? "OPERATOR" : "ADMIN",
      adminId: admin.adminId,
      fullName: admin.fullName,
      permissions: admin.permissions,
    };
  }
  return { id: user.id, role: "USER" };
}

/** Contexte admin strict (refuse un simple client). */
export async function requireAdmin(): Promise<{ actor: Actor; ctx: AdminContext }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw unauthorized();
  const ctx = await getAdminContext(user.id);
  if (!ctx || !ctx.isActive) throw forbidden("Accès réservé aux administrateurs");
  return {
    actor: { id: user.id, role: ctx.roleCode === "SUPERVISOR" ? "SUPERVISOR" : ctx.roleCode === "OPERATOR" ? "OPERATOR" : "ADMIN", adminId: ctx.adminId, fullName: ctx.fullName, permissions: ctx.permissions },
    ctx,
  };
}

/** Ouvre (ou prolonge) une session 2FA signée de 30 minutes. */
export async function grantTwofaSession(adminId: string): Promise<void> {
  const store = await cookies();
  store.set(TWOFA_SESSION_COOKIE, createTwofaSessionToken(adminId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: TWOFA_SESSION_TTL_SECONDS,
  });
}

/** Supprime la session 2FA (déconnexion). */
export async function clearTwofaSession(): Promise<void> {
  const store = await cookies();
  store.delete(TWOFA_SESSION_COOKIE);
}

async function hasValidTwofaSession(adminId: string): Promise<boolean> {
  const store = await cookies();
  const token = store.get(TWOFA_SESSION_COOKIE)?.value;
  return Boolean(token && verifyTwofaSessionToken(token, adminId));
}

/**
 * Garde 2FA sur les mutations admin : une session 2FA valide (cookie
 * signé, ouverte après une vérification TOTP) dispense de ressaisir le
 * code à chaque étape. Sinon, exige un code TOTP valide dans l'en-tête
 * `x-totp` lorsque l'admin a activé le TOTP.
 */
export async function requireTotpForMutation(req: Request, ctx: AdminContext): Promise<void> {
  if (!ctx.totpEnabled) {
    throw forbidden("2FA obligatoire : activez l'authentification à deux facteurs");
  }
  // Session 2FA déjà ouverte : on la prolonge (fenêtre glissante) et on
  // ne redemande pas de code pendant que l'admin travaille.
  if (await hasValidTwofaSession(ctx.adminId)) {
    await grantTwofaSession(ctx.adminId);
    return;
  }
  const code = (req.headers.get("x-totp") ?? "").trim();
  if (!/^\d{6}$/.test(code)) {
    throw forbidden("Code TOTP requis — saisissez le code à 6 chiffres de votre application 2FA");
  }
  const { data: row, error } = await createAdminClient()
    .from("admin_users")
    .select("totp_secret_enc")
    .eq("id", ctx.adminId)
    .maybeSingle();
  if (error || !row?.totp_secret_enc) throw forbidden("2FA obligatoire");
  const secret = row.totp_secret_enc.startsWith("v1.")
    ? decryptSecret(row.totp_secret_enc)
    : row.totp_secret_enc;
  if (!verifyTotp(secret, code)) {
    throw forbidden("Code TOTP invalide ou expiré — saisissez un nouveau code 2FA");
  }
  await grantTwofaSession(ctx.adminId);
}

/** Construit l'Actor admin pour les écritures. */
export function adminActor(ctx: AdminContext): Actor {
  return {
    id: ctx.authUserId,
    role: ctx.roleCode === "SUPERVISOR" ? "SUPERVISOR" : ctx.roleCode === "OPERATOR" ? "OPERATOR" : "ADMIN",
    adminId: ctx.adminId,
    fullName: ctx.fullName,
    permissions: ctx.permissions,
  };
}
