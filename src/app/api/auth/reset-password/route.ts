import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest } from "@/lib/services/errors";
import { logAudit, requestMeta } from "@/lib/services/audit";

const schema = z.object({ email: z.string().trim().toLowerCase().min(3) });

/** POST /api/auth/reset-password — envoie le lien de réinitialisation. */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const supabase = await createClient();
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

    const { error } = await supabase.auth.resetPasswordForEmail(input.email, {
      redirectTo: `${appUrl}/reset-password`,
    });
    // Réponse identique quelle que soit l'existence du compte (anti-énumération)
    if (error) console.error("[reset] envoi email :", error.message);

    const meta = requestMeta(req);
    await logAudit({
      actorRole: "SYSTEM",
      action: "auth.reset_requested",
      entityType: "users",
      data: { email: input.email },
      ip: meta.ip,
    });

    return { sent: true };
  });
}
