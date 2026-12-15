import { createClient } from "@/lib/supabase/server";
import { apiHandler } from "@/lib/api/http";
import { logAudit, requestMeta } from "@/lib/services/audit";

/** POST /api/auth/logout */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    await supabase.auth.signOut();
    if (user) {
      const meta = requestMeta(req);
      await logAudit({
        actorId: user.id,
        actorRole: "USER",
        action: "auth.logout",
        entityType: "users",
        entityId: user.id,
        ip: meta.ip,
      });
    }
    return { success: true };
  });
}
