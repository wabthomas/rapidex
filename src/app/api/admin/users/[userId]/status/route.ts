import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { setUserStatus } from "@/lib/services/users";

const schema = z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) });

/** POST /api/admin/users/[userId]/status — suspendre / réactiver. */
export async function POST(req: Request, ctx: { params: Promise<{ userId: string }> }) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const { actor } = await adminGuard(req, { permission: "users.manage", mutate: true });
    const { userId } = await ctx.params;
    await setUserStatus(actor, userId, input.status);
    return { status: input.status };
  });
}
