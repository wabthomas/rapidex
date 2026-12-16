import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { resolveActor } from "@/lib/services/authz";
import { createDraftOrder, listOrders } from "@/lib/services/orders";
import { badRequest } from "@/lib/services/errors";
import type { OrderStatus } from "@/lib/domain/status";

const createSchema = z
  .object({
    side: z.enum(["BUY", "SELL"]).default("BUY"),
    cryptoSymbol: z.string().trim().min(2).max(10),
    networkCode: z.string().trim().min(2).max(20),
    cryptoAmount: z.string().trim().regex(/^\d+(\.\d{1,18})?$/, "Montant invalide"),
    walletAddress: z.string().trim().min(26).max(200).optional(),
    payoutMomoNumber: z.string().trim().min(6).max(30).optional(),
    payoutMomoOperator: z.string().trim().min(2).max(30).optional(),
  })
  .refine(
    (d) =>
      d.side === "SELL"
        ? Boolean(d.payoutMomoNumber && d.payoutMomoOperator)
        : Boolean(d.walletAddress),
    { message: "ACHAT : adresse de portefeuille requise · VENTE : numéro et opérateur Mobile Money requis" },
  );

/** GET /api/orders — liste des commandes de l'utilisateur. */
export async function GET(req: Request) {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const url = new URL(req.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const rawStatus = url.searchParams.get("status");
    const status =
      rawStatus && rawStatus !== "ALL" ? (rawStatus as OrderStatus) : undefined;
    const result = await listOrders({
      userId: actor.id,
      page: Number.isFinite(page) ? page : 1,
      pageSize: 20,
      status,
    });
    return result;
  });
}

/** POST /api/orders — création d'une commande (brouillon + snapshot du taux). */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const input = createSchema.parse(await readJson(req));
    const fwd = req.headers.get("x-forwarded-for");
    const { order } = await createDraftOrder({
      actor,
      side: input.side,
      cryptoSymbol: input.cryptoSymbol,
      networkCode: input.networkCode,
      cryptoAmount: input.cryptoAmount,
      walletAddress: input.walletAddress,
      payoutMomoNumber: input.payoutMomoNumber,
      payoutMomoOperator: input.payoutMomoOperator,
      ip: fwd ? fwd.split(",")[0].trim() : null,
    });
    if (!order.reference) throw badRequest("Référence non générée");
    return { reference: order.reference, status: order.status };
  });
}
