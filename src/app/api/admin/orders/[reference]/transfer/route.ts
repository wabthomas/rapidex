import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { recordTransfer } from "@/lib/services/transfers";

const schema = z.object({
  txid: z.string().trim().min(8, "TXID trop court (min. 8 caractères)").max(128),
  fromAddress: z.string().trim().min(26, "Adresse expéditrice invalide").max(200),
  toAddress: z.string().trim().min(26, "Adresse destinataire invalide").max(200),
  quantity: z.coerce.string().trim().regex(/^\d+(\.\d{1,18})?$/, "Quantité invalide"),
  sentAt: z.string().datetime().optional(),
});

/** POST /api/admin/orders/[reference]/transfer — enregistre le transfert blockchain. */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const { actor, ctx: adminCtx } = await adminGuard(req, {
      permission: "transfers.record",
      mutate: true,
    });
    const { reference } = await ctx.params;
    const { transferId } = await recordTransfer({
      ctx: adminCtx,
      actor,
      reference: reference.toUpperCase(),
      txid: input.txid,
      fromAddress: input.fromAddress,
      toAddress: input.toAddress,
      quantity: input.quantity,
      sentAt: input.sentAt,
    });
    return { transferId, status: "CRYPTO_BROADCAST" };
  });
}
