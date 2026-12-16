import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { resolveActor } from "@/lib/services/authz";
import { getProfile, updateProfile } from "@/lib/services/users";

const patchSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().regex(/^\+?[0-9 ]{7,20}$/).optional(),
  city: z.string().trim().max(80).optional(),
  address: z.string().trim().max(200).optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")).optional(),
  preferredLanguage: z.enum(["fr", "en", "sw"]).optional(),
  preferredCurrency: z.enum(["RWF", "USD", "EUR"]).optional(),
});

/** GET /api/me — profil + rôle + permissions admin. */
export async function GET() {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const { user, profile } = await getProfile(actor);
    const admin =
      actor.adminId && actor.permissions
        ? { adminId: actor.adminId, role: actor.role, permissions: [...actor.permissions] }
        : null;
    return { user, profile, role: actor.role, admin };
  });
}

/** PATCH /api/me — mise à jour du profil. */
export async function PATCH(req: Request) {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const input = patchSchema.parse(await readJson(req));
    await updateProfile(actor, input);
    return { success: true };
  });
}
