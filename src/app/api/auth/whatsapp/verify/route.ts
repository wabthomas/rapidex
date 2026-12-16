import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest, rateLimited } from "@/lib/services/errors";
import { createClient } from "@/lib/supabase/server";
import { isLoginBlocked, recordLoginAttempt } from "@/lib/services/ratelimit";
import { logAudit, requestMeta } from "@/lib/services/audit";
import { getAdminContext } from "@/lib/services/authz";
import { maskPhone, mapSocialAuthError, normalizeAuthPhone } from "@/lib/services/auth-social";

const schema = z.object({
  phone: z.string().trim().min(6).max(20),
  token: z.string().trim().regex(/^\d{6}$/, "Code à6 chiffres"),
});

/**
 * POST /api/auth/whatsapp/verify — vérifie le code OTP WhatsApp et ouvre la
 * session (mêmes cookies que la connexion email). Première vérification =
 * création du compte si inexistant (flux phone OTP Supabase).
 */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const phone = normalizeAuthPhone(input.phone);
    if (!phone) throw badRequest("Numéro invalide");

    const meta = requestMeta(req);
    if (await isLoginBlocked(phone)) {
      await logAudit({
        actorRole: "SYSTEM",
        action: "auth.login_blocked",
        entityType: "users",
        data: { phone: maskPhone(phone), method: "whatsapp" },
        ip: meta.ip,
      });
      throw rateLimited("Trop de tentatives de connexion. Réessayez dans 15 minutes.");
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.verifyOtp({
      phone,
      token: input.token,
      type: "sms",
    });

    if (error || !data.user || !data.session) {
      await recordLoginAttempt(phone, meta.ip, false);
      await logAudit({
        actorRole: "SYSTEM",
        action: "auth.login_failed",
        entityType: "users",
        data: { phone: maskPhone(phone), method: "whatsapp", reason: error?.message ?? "no_session" },
        ip: meta.ip,
      });
      throw badRequest(mapSocialAuthError(error ?? "otp invalid"));
    }

    await recordLoginAttempt(phone, meta.ip, true);
    const adminCtx = await getAdminContext(data.user.id);
    await logAudit({
      actorId: data.user.id,
      actorRole: adminCtx?.roleCode ?? "USER",
      action: "auth.login",
      entityType: "users",
      entityId: data.user.id,
      data: { method: "whatsapp", phone: maskPhone(phone) },
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      userId: data.user.id,
      isAdmin: Boolean(adminCtx && adminCtx.isActive),
      requires2faSetup: Boolean(adminCtx && adminCtx.isActive && !adminCtx.totpEnabled),
    };
  });
}
