import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest } from "@/lib/services/errors";

/** GET /api/admin/audit?search=&page= — journal d'audit. */
export async function GET(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "audit.read" });
    const url = new URL(req.url);
    const page = Number(url.searchParams.get("page") ?? "1") || 1;
    const pageSize = 50;
    const search = url.searchParams.get("search");

    const supabase = createAdminClient();
    let q = supabase
      .from("audit_logs")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);
    if (search) q = q.or(`action.ilike.%${search}%,entity_id.ilike.%${search}%,actor_role.ilike.%${search}%`);

    const { data, error, count } = await q;
    if (error) throw badRequest("Journal indisponible");

    return {
      total: count ?? 0,
      page,
      rows: (data ?? []).map((a) => ({
        id: a.id,
        actorId: a.actor_id,
        actorRole: a.actor_role,
        action: a.action,
        entityType: a.entity_type,
        entityId: a.entity_id,
        ip: a.ip,
        data: a.data,
        createdAt: a.created_at,
      })),
    };
  });
}
