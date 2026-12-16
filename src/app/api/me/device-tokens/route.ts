import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest } from "@/lib/services/errors";
import { resolveActor } from "@/lib/services/authz";
import { createAdminClient } from "@/lib/supabase/admin";

const registerSchema = z.object({
  token: z.string().trim().min(20).max(4096),
  platform: z.enum(["ANDROID", "IOS", "WEB"]),
});

/**
 * GET /api/me/device-tokens — appareils enregistrés de l'utilisateur.
 * POST — enregistre/actualise un jeton FCM (1 appareil = 1 jeton, upsert).
 * DELETE — retire un jeton (désinscription push).
 */
export async function GET() {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("device_tokens")
      .select("id, platform, enabled, last_seen_at, created_at")
      .eq("user_id", actor.id)
      .order("last_seen_at", { ascending: false });
    return {
      tokens: (data ?? []).map(
        (t: {
          id: string;
          platform: string;
          enabled: boolean;
          last_seen_at: string;
          created_at: string;
        }) => ({
          id: t.id,
          platform: t.platform,
          enabled: t.enabled,
          lastSeenAt: t.last_seen_at,
          createdAt: t.created_at,
        }),
      ),
      pushConfigured: Boolean(
        process.env.FCM_PROJECT_ID && process.env.FCM_CLIENT_EMAIL && process.env.FCM_PRIVATE_KEY,
      ),
    };
  });
}

export async function POST(req: Request) {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const input = registerSchema.parse(await readJson(req));
    const supabase = createAdminClient();

    // Upsert par token : un jeton réutilisé (reinstall) appartient au dernier
    // utilisateur connecté — jamais d'appartenance figée.
    const { error } = await supabase.from("device_tokens").upsert(
      {
        user_id: actor.id,
        token: input.token,
        platform: input.platform,
        enabled: true,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "token" },
    );
    if (error) throw badRequest("Enregistrement du jeton impossible");
    return { registered: true };
  });
}

export async function DELETE(req: Request) {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const input = z.object({ token: z.string().trim().min(20).max(4096) }).parse(
      await readJson(req),
    );
    const supabase = createAdminClient();
    const { error } = await supabase
      .from("device_tokens")
      .delete()
      .eq("user_id", actor.id)
      .eq("token", input.token);
    if (error) throw badRequest("Désinscription impossible");
    return { removed: true };
  });
}
