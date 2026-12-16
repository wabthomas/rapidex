import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { listOrders } from "@/lib/services/orders";
import type { OrderStatus } from "@/lib/domain/status";

/** GET /api/admin/orders/export — export CSV des commandes (jusqu'à 5000 lignes). */
export async function GET(req: Request) {
  const guardResult = await adminGuard(req, { permission: "reports.export" });
  void guardResult;

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const result = await listOrders({
    search: url.searchParams.get("search") ?? undefined,
    status: status && status !== "ALL" ? (status as OrderStatus) : undefined,
    page: 1,
    pageSize: 100,
  });

  // Récupère les pages suivantes si > 100
  let rows = result.rows;
  let page = 2;
  while (rows.length < Math.min(result.total, 5000) && page <= 50) {
    const next = await listOrders({
      search: url.searchParams.get("search") ?? undefined,
      status: status && status !== "ALL" ? (status as OrderStatus) : undefined,
      page,
      pageSize: 100,
    });
    if (next.rows.length === 0) break;
    rows = rows.concat(next.rows);
    page++;
  }

  const header = [
    "reference",
    "client",
    "email",
    "crypto",
    "reseau",
    "montant_crypto",
    "montant_total",
    "devise",
    "statut",
    "cree_le",
    "recu_le",
    "termine_le",
  ];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.reference,
        r.user_name ?? "",
        r.user_email ?? "",
        r.crypto_symbol,
        r.network_code,
        r.crypto_amount,
        r.total_fiat_amount,
        r.fiat_currency,
        r.status,
        r.created_at,
        r.received_at ?? "",
        r.completed_at ?? "",
      ]
        .map(esc)
        .join(","),
    );
  }

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="mg-exchange-commandes-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
