import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { startReview } from "@/lib/services/verification";

/** POST /api/admin/orders/[reference]/review — ouvre le dossier (SUBMITTED → UNDER_REVIEW). */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { actor, ctx: adminCtx } = await adminGuard(req, { permission: "payments.review", mutate: true });
    const { reference } = await ctx.params;
    await startReview({ ctx: adminCtx, actor, reference: reference.toUpperCase() });
    return { status: "PAYMENT_UNDER_REVIEW" };
  });
}
