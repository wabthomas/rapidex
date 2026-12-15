import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { requestRefund } from "@/lib/services/disputes";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest } from "@/lib/services/errors";

const schema = z.object({
  reference: z.string().trim().min(4).max(40),
  reason: z.string().trim().min(5).max(2000),
  amount: z.string().trim().regex(/^\d+(\.\d{1,2})?$/).optional(),
});

/** POST /api/admin/refunds — demande de remboursement. */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const { actor, ctx } = await adminGuard(req, { permission: "refunds.request", mutate: true });
    const { refundId } = await requestRefund({
      ctx,
      actor,
      reference: input.reference.toUpperCase(),
      reason: input.reason,
      amount: input.amount,
    });
    return { refundId, status: "REFUND_PENDING" };
  });
}

/** GET /api/admin/refunds — liste des remboursements. */
export async function GET(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "orders.read" });
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("refunds")
      .select("*, exchange_orders!inner(reference)")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw badRequest("Liste impossible");
    return {
      items: (data ?? []).map((r) => {
        const row = r as unknown as {
          id: string;
          amount: string;
          currency: string;
          status: string;
          reason: string;
          momo_reference: string | null;
          created_at: string;
          exchange_orders: { reference: string };
        };
        return {
          id: row.id,
          reference: row.exchange_orders.reference,
          amount: row.amount,
          currency: row.currency,
          status: row.status,
          reason: row.reason,
          momoReference: row.momo_reference,
          createdAt: row.created_at,
        };
      }),
    };
  });
}
