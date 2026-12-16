import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest, conflict } from "@/lib/services/errors";
import { logAudit, requestMeta } from "@/lib/services/audit";

const schema = z.object({
  email: z.string().trim().toLowerCase().regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, "Email invalide").max(254),
  password: z.string().min(8, "8 caractères minimum").max(128),
  fullName: z.string().trim().min(2, "Nom requis").max(120),
  phone: z.string().trim().regex(/^\+?[0-9 ]{7,20}$/, "Numéro invalide").optional().or(z.literal("")),
  country: z.string().trim().regex(/^[A-Z]{2}$/).optional(),
});

/** POST /api/auth/register — inscription client. */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const body = await readJson(req);
    const input = schema.parse(body);

    const supabase = await createClient();
    const { data, error } = await supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: { data: { full_name: input.fullName } },
    });
    if (error) {
      if (error.message.toLowerCase().includes("already")) {
        throw conflict("EMAIL_TAKEN", "Un compte existe déjà avec cet email");
      }
      throw badRequest(error.message);
    }
    if (!data.user) throw badRequest("Création du compte impossible");

    // Profil applicatif (users + user_profiles)
    const admin = createAdminClient();
    const { error: userErr } = await admin.from("users").upsert(
      {
        id: data.user.id,
        email: input.email,
        phone: input.phone || null,
        full_name: input.fullName,
        country: input.country ?? null,
        status: "ACTIVE",
      },
      { onConflict: "id" },
    );
    if (userErr) console.error("[register] users upsert :", userErr);

    const { error: profErr } = await admin
      .from("user_profiles")
      .upsert({ user_id: data.user.id }, { onConflict: "user_id" });
    if (profErr) console.error("[register] profiles upsert :", profErr);

    const meta = requestMeta(req);
    await logAudit({
      actorId: data.user.id,
      actorRole: "USER",
      action: "auth.registered",
      entityType: "users",
      entityId: data.user.id,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    return {
      userId: data.user.id,
      email: input.email,
      needsConfirmation: data.session === null,
    };
  });
}
