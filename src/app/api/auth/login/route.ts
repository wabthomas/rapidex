import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest, rateLimited } from "@/lib/services/errors";
import { isLoginBlocked, recordLoginAttempt } from "@/lib/services/ratelimit";
import { getAdminContext } from "@/lib/services/authz";
import { logAudit, requestMeta } from "@/lib/services/audit";

const schema = z.object({
  email: z.string().trim().toLowerCase().min(3),
  password: z.string().min(1),
});

/**
 * POST /api/auth/login — connexion avec rate-limit applicatif
 * (5 échecs / 15 min / identifiant) en plus des protections Supabase.
 */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const body = await readJson(req);
    const input = schema.parse(body);
    const meta = requestMeta(req);

    if (await isLoginBlocked(input.email)) {
      await logAudit({
        actorRole: "SYSTEM",
        action: "auth.login_blocked",
        entityType: "users",
        data: { email: input.email },
        ip: meta.ip,
      });
      throw rateLimited("Trop de tentatives de connexion. Réessayez dans 15 minutes.");
    }

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });

    if (error || !data.session) {
      await recordLoginAttempt(input.email, meta.ip, false);
      await logAudit({
        actorRole: "SYSTEM",
        action: "auth.login_failed",
        entityType: "users",
        data: { email: input.email },
        ip: meta.ip,
      });
      throw badRequest("Email ou mot de passe incorrect");
    }

    await recordLoginAttempt(input.email, meta.ip, true);

    // Détection du compte administrateur (redirection back-office)
    const adminCtx = await getAdminContext(data.user.id);
    await logAudit({
      actorId: data.user.id,
      actorRole: adminCtx?.roleCode ?? "USER",
      action: "auth.login",
      entityType: "users",
      entityId: data.user.id,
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
