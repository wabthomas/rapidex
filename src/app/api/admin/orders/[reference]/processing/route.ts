import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { startProcessing } from "@/lib/services/transfers";

/** POST /api/admin/orders/[reference]/processing — PAYMENT_RECEIVED → CRYPTO_PROCESSING. */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { actor, ctx: adminCtx } = await adminGuard(req, {
      permission: "transfers.execute",
      mutate: true,
    });
    const { reference } = await ctx.params;
    await startProcessing({ ctx: adminCtx, actor, reference: reference.toUpperCase() });
    return { status: "CRYPTO_PROCESSING" };
  });
}
