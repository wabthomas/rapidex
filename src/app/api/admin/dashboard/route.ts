import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest } from "@/lib/services/errors";

/** GET /api/admin/dashboard — statistiques du back-office. */
export async function GET(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "orders.read" });
    const supabase = createAdminClient();

    const [stats, queue, disputes, kyc, recent] = await Promise.all([
      supabase.from("v_admin_dashboard_stats").select("*").maybeSingle(),
      supabase
        .from("exchange_orders")
        .select("id, status")
        .in("status", ["PAYMENT_SUBMITTED", "PAYMENT_UNDER_REVIEW"])
        .limit(1000),
      supabase.from("disputes").select("id, status").in("status", ["OPEN", "UNDER_REVIEW"]),
      supabase.from("identity_verifications").select("id, status").eq("status", "PENDING"),
      supabase
        .from("exchange_orders")
        .select(
          "reference, status, total_fiat_amount, fiat_currency, created_at, users!inner(email), cryptocurrencies!inner(symbol)",
        )
        .order("created_at", { ascending: false })
        .limit(8),
    ]);
    if (stats.error) throw badRequest("Statistiques indisponibles");

    const s = stats.data;
    return {
      totalOrders: Number(s?.total_orders ?? 0),
      awaitingPayment: Number(s?.awaiting_payment ?? 0),
      paymentsDeclared: Number(s?.payments_declared ?? 0),
      paymentsConfirmed: Number(s?.payments_confirmed ?? 0),
      cryptosSent: Number(s?.cryptos_sent ?? 0),
      completed: Number(s?.completed ?? 0),
      rejected: Number(s?.rejected ?? 0),
      volumeProcessed: Number(s?.volume_processed ?? 0),
      commissionsGenerated: Number(s?.commissions_generated ?? 0),
      verificationQueue: queue.data?.length ?? 0,
      openDisputes: disputes.data?.length ?? 0,
      pendingKyc: kyc.data?.length ?? 0,
      recentOrders: (recent.data ?? []).map((r) => {
        const row = r as unknown as {
          reference: string;
          status: string;
          total_fiat_amount: string;
          fiat_currency: string;
          created_at: string;
          users: { email: string };
          cryptocurrencies: { symbol: string };
        };
        return {
          reference: row.reference,
          status: row.status,
          total: row.total_fiat_amount,
          currency: row.fiat_currency,
          createdAt: row.created_at,
          email: row.users.email,
          symbol: row.cryptocurrencies.symbol,
        };
      }),
    };
  });
}
