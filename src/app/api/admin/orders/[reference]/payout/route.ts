import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { confirmPayout, recordPayout, startPayout } from "@/lib/services/payouts";

const schema = z.object({
  action: z.enum(["start", "record", "confirm"]),
  /** record : référence opérateur Mobile Money (preuve d'envoi réel) */
  momoReference: z.string().trim().min(3).max(60).optional(),
  /** record : date/heure d'envoi (ISO) */
  sentAt: z.string().trim().min(4).max(40).optional(),
  /** confirm : commentaire (motif constaté) */
  comment: z.string().trim().max(500).optional(),
});

const ACTION_PERMISSION: Record<string, string> = {
  start: "transfers.execute",
  record: "transfers.record",
  confirm: "transfers.track",
};

/**
 * POST /api/admin/orders/[reference]/payout — crédit Mobile Money (VENTE).
 *  start   : PAYMENT_RECEIVED → CRYPTO_PROCESSING (préparer)
 *  record  : CRYPTO_PROCESSING → CRYPTO_BROADCAST (MoMo envoyé, réf. obligatoire)
 *  confirm : → BLOCKCHAIN_CONFIRMING → COMPLETED (crédit constaté)
 */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const body = await readJson(req);
    const input = schema.parse(body);

    const { actor, ctx: adminCtx } = await adminGuard(req, {
      permission: ACTION_PERMISSION[input.action],
      mutate: true,
    });
    const reference = (await ctx.params).reference.toUpperCase();

    if (input.action === "start") {
      await startPayout({ ctx: adminCtx, actor, reference });
    } else if (input.action === "record") {
      await recordPayout({
        ctx: adminCtx,
        actor,
        reference,
        momoReference: input.momoReference ?? "",
        sentAt: input.sentAt ?? null,
      });
    } else {
      await confirmPayout({ ctx: adminCtx, actor, reference, comment: input.comment ?? null });
    }

    return { success: true, action: input.action };
  });
}
