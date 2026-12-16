import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { resolveActor } from "@/lib/services/authz";
import { confirmOrder } from "@/lib/services/orders";

const schema = z.object({ walletAddressConfirmed: z.literal(true) });

/** POST /api/orders/[reference]/confirm — DRAFT → PAYMENT_PENDING. */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { reference } = await ctx.params;
    const actor = await resolveActor();
    const input = schema.parse(await readJson(req));
    const { order } = await confirmOrder({
      actor,
      reference: reference.toUpperCase(),
      walletAddressConfirmed: input.walletAddressConfirmed,
    });
    return { reference: order.reference, status: order.status, paymentDeadline: order.payment_deadline };
  });
}
