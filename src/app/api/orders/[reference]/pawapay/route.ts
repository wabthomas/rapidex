import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest } from "@/lib/services/errors";
import { resolveActor } from "@/lib/services/authz";
import { getPawapayStatus, initiatePawapayDeposit } from "@/lib/services/pawapay";

const initSchema = z.object({
  phoneNumber: z.string().trim().min(6).max(20),
  provider: z.string().trim().min(3).max(40).optional(),
});

/**
 * GET /api/orders/[reference]/pawapay — état du dépôt PawaPay
 * (?refresh=1 → re-check serveur de la source de vérité).
 */
export async function GET(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { reference } = await ctx.params;
    const actor = await resolveActor();
    const refresh = new URL(req.url).searchParams.get("refresh") === "1";
    const deposit = await getPawapayStatus({
      actor,
      reference: reference.toUpperCase(),
      refresh,
    });
    return { deposit };
  });
}

/**
 * POST /api/orders/[reference]/pawapay — initie un paiement PawaPay
 * (PUSH sur le téléphone du client). Le depositId UUIDv4 est persisté
 * avant l'appel provider (idempotence PawaPay).
 */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { reference } = await ctx.params;
    const actor = await resolveActor();
    const input = initSchema.parse(await readJson(req));
    const result = await initiatePawapayDeposit({
      actor,
      reference: reference.toUpperCase(),
      phoneNumber: input.phoneNumber,
      provider: input.provider ?? null,
    });
    if (result.status === "REJECTED") {
      throw badRequest("PawaPay a refusé la demande — vérifiez le numéro et l'opérateur");
    }
    return result;
  });
}
