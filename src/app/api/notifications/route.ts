import { apiHandler, readJson } from "@/lib/api/http";
import { resolveActor } from "@/lib/services/authz";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, forbidden } from "@/lib/services/errors";
import { z } from "zod";

/** GET /api/notifications — centre de notifications de l'utilisateur. */
export async function GET() {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", actor.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw badRequest("Lecture impossible");
    const rows = data ?? [];
    return {
      notifications: rows.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        data: n.data,
        read: n.read_at !== null,
        createdAt: n.created_at,
      })),
      unreadCount: rows.filter((n) => n.read_at === null).length,
    };
  });
}

const readSchema = z.object({ ids: z.array(z.number()).optional(), all: z.boolean().optional() });

/** POST /api/notifications/read — marque comme lue. */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const input = readSchema.parse(await readJson(req));
    const supabase = createAdminClient();

    let q = supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("user_id", actor.id)
      .is("read_at", null);
    if (input.ids && input.ids.length > 0) q = q.in("id", input.ids);
    else if (!input.all) throw badRequest("ids ou all requis");

    const { error } = await q;
    if (error) throw forbidden("Mise à jour impossible");
    return { success: true };
  });
}
