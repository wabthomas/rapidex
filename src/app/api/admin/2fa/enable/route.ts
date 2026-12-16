import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, forbidden } from "@/lib/services/errors";
import { adminGuard } from "@/lib/api/admin-guard";
import { grantTwofaSession } from "@/lib/services/authz";
import { verifyTotp } from "@/lib/services/totp";
import { decryptSecret } from "@/lib/services/secret-box";
import { logAudit } from "@/lib/services/audit";

const schema = z.object({ code: z.string().regex(/^\d{6}$/, "Code à 6 chiffres") });

/** POST /api/admin/2fa/enable — active la 2FA après vérification d'un code. */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const { actor, ctx } = await adminGuard(req, { mutate: false });
    const input = schema.parse(await readJson(req));

    const supabase = createAdminClient();
    const { data: row } = await supabase
      .from("admin_users")
      .select("totp_secret_enc")
      .eq("id", ctx.adminId)
      .maybeSingle();
    if (!row?.totp_secret_enc) throw badRequest("Lancez d'abord l'installation (setup)");

    const secret = decryptSecret(row.totp_secret_enc);
    if (!verifyTotp(secret, input.code)) {
      throw forbidden("Code incorrect — vérifiez l'heure de votre appareil");
    }

    const { error } = await supabase
      .from("admin_users")
      .update({ totp_enabled: true, totp_enrolled_at: new Date().toISOString() })
      .eq("id", ctx.adminId);
    if (error) throw badRequest("Activation impossible");

    // Le code vient d'être vérifié : on ouvre directement une session 2FA.
    await grantTwofaSession(ctx.adminId);

    await logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "admin.2fa_enabled",
      entityType: "admin_users",
      entityId: ctx.adminId,
    });

    return { enabled: true };
  });
}
