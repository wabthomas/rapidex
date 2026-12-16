import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { trackConfirmations } from "@/lib/services/transfers";

const schema = z.object({ confirmations: z.number().int().min(0).max(1_000_000) });

/** POST /api/admin/orders/[reference]/track — mets à jour les confirmations réseau. */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const { actor, ctx: adminCtx } = await adminGuard(req, {
      permission: "transfers.track",
      mutate: true,
    });
    const { reference } = await ctx.params;
    const result = await trackConfirmations({
      ctx: adminCtx,
      actor,
      reference: reference.toUpperCase(),
      confirmations: input.confirmations,
    });
    return result;
  });
}
