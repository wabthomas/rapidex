import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { syncMarketRates } from "@/lib/services/market-sync";

function unauthorized(message: string): Response {
  return Response.json(
    { ok: false, error: { code: "UNAUTHORIZED", message } },
    { status: 401 },
  );
}

/**
 * GET /api/cron/sync-rates — déclencheur cron Vercel (toutes les2 min).
 * Auth : `Authorization: Bearer ${CRON_SECRET}` (jamais de secret en base).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return unauthorized("CRON_SECRET manquant ou invalide");
  }
  return apiHandler(async () => syncMarketRates());
}

/**
 * POST /api/cron/sync-rates — synchronisation manuelle (admin, réglages → Taux).
 * Force l'écrasement des taux `MANUAL` (reprise du rythme marché).
 */
export async function POST(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "settings.manage", mutate: true });
    return syncMarketRates({ force: true });
  });
}
