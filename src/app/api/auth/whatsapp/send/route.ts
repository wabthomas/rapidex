import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest, rateLimited } from "@/lib/services/errors";
import { createClient } from "@/lib/supabase/server";
import { isLoginBlocked, recordLoginAttempt } from "@/lib/services/ratelimit";
import { logAudit, requestMeta } from "@/lib/services/audit";
import { maskPhone, mapSocialAuthError, normalizeAuthPhone } from "@/lib/services/auth-social";

const schema = z.object({ phone: z.string().trim().min(6).max(20) });

/**
 * POST /api/auth/whatsapp/send — envoie un code OTP sur WhatsApp
 * (Supabase phone auth, canal whatsapp). Voir docs/architecture.md §14.
 */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const phone = normalizeAuthPhone(input.phone);
    if (!phone) throw badRequest("Numéro Mobile Money invalide (format : 07… ou +2507…)");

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
    const { error } = await supabase.auth.signInWithOtp({
      phone,
      options: { channel: "whatsapp" },
    });

    if (error) {
      await recordLoginAttempt(phone, meta.ip, false);
      await logAudit({
        actorRole: "SYSTEM",
        action: "auth.login_failed",
        entityType: "users",
        data: { phone: maskPhone(phone), method: "whatsapp", reason: error.message },
        ip: meta.ip,
      });
      throw badRequest(mapSocialAuthError(error));
    }

    return { sentTo: maskPhone(phone), expiresIn: 60 };
  });
}
