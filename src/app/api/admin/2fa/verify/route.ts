import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";

/**
 * POST /api/admin/2fa/verify — valide le code TOTP fourni (en-tête x-totp)
 * et ouvre une session 2FA signée de 30 minutes. Permet à l'admin de saisir
 * son code une seule fois, sans attendre l'échec d'une action métier.
 */
export async function POST(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { mutate: true });
    return { verified: true };
  });
}
