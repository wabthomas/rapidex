import { apiHandler } from "@/lib/api/http";
import { requireAdmin } from "@/lib/services/authz";

/** GET /api/admin/me — contexte administrateur + état 2FA. */
export async function GET() {
  return apiHandler(async () => {
    const { ctx } = await requireAdmin();
    return {
      adminId: ctx.adminId,
      fullName: ctx.fullName,
      role: ctx.roleCode,
      roleName: ctx.roleName,
      permissions: [...ctx.permissions],
      totpEnabled: ctx.totpEnabled,
      requires2faSetup: !ctx.totpEnabled,
    };
  });
}
