import { apiHandler } from "@/lib/api/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest } from "@/lib/services/errors";
import { adminGuard } from "@/lib/api/admin-guard";
import { generateTotpSecret, otpauthUri } from "@/lib/services/totp";
import { encryptSecret } from "@/lib/services/secret-box";
import { logAudit } from "@/lib/services/audit";

/**
 * POST /api/admin/2fa/setup — génère un secret TOTP (chiffré) à scanner.
 * L'activation réelle passe par /2fa/enable avec un code valide.
 */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const { actor, ctx } = await adminGuard(req, { mutate: false });
    if (ctx.totpEnabled) throw badRequest("La 2FA est déjà activée");

    const secret = generateTotpSecret();
    const supabase = createAdminClient();
    const { error } = await supabase
      .from("admin_users")
      .update({ totp_secret_enc: encryptSecret(secret) })
      .eq("id", ctx.adminId)
      .is("totp_enrolled_at", null);
    if (error) throw badRequest("Enregistrement du secret impossible");

    await logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "admin.2fa_setup",
      entityType: "admin_users",
      entityId: ctx.adminId,
    });

    return {
      secret,
      otpauth: otpauthUri(secret, ctx.fullName ?? "Administrateur"),
      account: ctx.fullName ?? "Administrateur MG-Exchange",
    };
  });
}
