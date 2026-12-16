import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { listExecutionQueue } from "@/lib/services/transfers";
import { badRequest } from "@/lib/services/errors";

/**
 * GET /api/admin/queues?kind=verification|transfers|disputes|kyc
 * Files de travail du back-office.
 */
export async function GET(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "orders.read" });
    const url = new URL(req.url);
    const kind = url.searchParams.get("kind") ?? "verification";
    const supabase = createAdminClient();

    if (kind === "verification") {
      const { data, error } = await supabase
        .from("exchange_orders")
        .select(
          "reference, status, total_fiat_amount, fiat_currency, created_at, updated_at, users!inner(email, full_name), cryptocurrencies!inner(symbol), blockchain_networks!inner(code)",
        )
        .in("status", ["PAYMENT_SUBMITTED", "PAYMENT_UNDER_REVIEW"])
        .order("created_at", { ascending: true });
      if (error) throw badRequest("File indisponible");
      return {
        items: (data ?? []).map((r) => {
          const row = r as unknown as {
            reference: string;
            status: string;
            total_fiat_amount: string;
            fiat_currency: string;
            created_at: string;
            updated_at: string;
            users: { email: string; full_name: string | null };
            cryptocurrencies: { symbol: string };
            blockchain_networks: { code: string };
          };
          return {
            reference: row.reference,
            status: row.status,
            total: row.total_fiat_amount,
            currency: row.fiat_currency,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            email: row.users.email,
            name: row.users.full_name,
            symbol: row.cryptocurrencies.symbol,
            network: row.blockchain_networks.code,
          };
        }),
      };
    }

    if (kind === "transfers") {
      return { items: await listExecutionQueue() };
    }

    if (kind === "disputes") {
      const { data, error } = await supabase
        .from("disputes")
        .select("*, exchange_orders!inner(reference, total_fiat_amount, fiat_currency), users!inner(email)")
        .in("status", ["OPEN", "UNDER_REVIEW"])
        .order("created_at", { ascending: true });
      if (error) throw badRequest("File indisponible");
      return { items: data ?? [] };
    }

    if (kind === "kyc") {
      const { data, error } = await supabase
        .from("identity_verifications")
        .select("*, users!inner(email, full_name)")
        .eq("status", "PENDING")
        .order("submitted_at", { ascending: true });
      if (error) throw badRequest("File indisponible");
      return { items: data ?? [] };
    }

    throw badRequest("kind inconnu : verification | transfers | disputes | kyc");
  });
}
