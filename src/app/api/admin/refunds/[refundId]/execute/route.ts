import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { executeRefund } from "@/lib/services/disputes";

const schema = z.object({ momoReference: z.string().trim().min(3).max(60) });

/** POST /api/admin/refunds/[refundId]/execute — exécution (superviseur, 2FA). */
export async function POST(req: Request, ctx: { params: Promise<{ refundId: string }> }) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const { actor, ctx: adminCtx } = await adminGuard(req, {
      permission: "refunds.execute",
      mutate: true,
    });
    const { refundId } = await ctx.params;
    await executeRefund({ ctx: adminCtx, actor, refundId, momoReference: input.momoReference });
    return { status: "REFUNDED" };
  });
}
