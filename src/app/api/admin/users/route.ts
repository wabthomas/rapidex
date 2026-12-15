import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { listUsers } from "@/lib/services/users";

/** GET /api/admin/users?search=&page= — liste des clients. */
export async function GET(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "users.read" });
    const url = new URL(req.url);
    const result = await listUsers(
      url.searchParams.get("search") ?? undefined,
      Number(url.searchParams.get("page") ?? "1") || 1,
      25,
    );
    return {
      total: result.total,
      page: result.page,
      rows: result.rows.map((u) => {
        const row = u as unknown as {
          id: string;
          email: string;
          full_name: string | null;
          phone: string | null;
          country: string | null;
          status: string;
          kyc_status: string;
          created_at: string;
        };
        return {
          id: row.id,
          email: row.email,
          fullName: row.full_name,
          phone: row.phone,
          country: row.country,
          status: row.status,
          kycStatus: row.kyc_status,
          createdAt: row.created_at,
        };
      }),
    };
  });
}
