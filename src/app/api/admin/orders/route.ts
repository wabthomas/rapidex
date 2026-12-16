import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { listOrders } from "@/lib/services/orders";
import type { OrderStatus } from "@/lib/domain/status";

/**
 * GET /api/admin/orders?search=&status=&page=&pageSize=
 * Table des commandes : recherche, filtre, pagination.
 */
export async function GET(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "orders.read" });
    const url = new URL(req.url);
    const status = url.searchParams.get("status");
    const result = await listOrders({
      search: url.searchParams.get("search") ?? undefined,
      status: status && status !== "ALL" ? (status as OrderStatus) : undefined,
      page: Number(url.searchParams.get("page") ?? "1") || 1,
      pageSize: Number(url.searchParams.get("pageSize") ?? "20") || 20,
    });
    return {
      ...result,
      rows: result.rows.map((r) => ({
        reference: r.reference,
        status: r.status,
        userEmail: r.user_email,
        userName: r.user_name,
        cryptoSymbol: r.crypto_symbol,
        networkCode: r.network_code,
        cryptoAmount: r.crypto_amount,
        totalFiat: r.total_fiat_amount,
        currency: r.fiat_currency,
        createdAt: r.created_at,
        receivedAt: r.received_at,
        completedAt: r.completed_at,
      })),
    };
  });
}
