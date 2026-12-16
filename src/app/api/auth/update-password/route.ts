import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest, unauthorized } from "@/lib/services/errors";
import { logAudit } from "@/lib/services/audit";

const schema = z.object({
  password: z.string().min(8, "8 caractères minimum").max(128),
});

/** POST /api/auth/update-password — après clic sur le lien de reset. */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw unauthorized("Session expirée — demandez un nouveau lien");

    const { error } = await supabase.auth.updateUser({ password: input.password });
    if (error) throw badRequest(error.message);

    await logAudit({
      actorId: user.id,
      actorRole: "USER",
      action: "auth.password_updated",
      entityType: "users",
      entityId: user.id,
    });
    return { success: true };
  });
}
