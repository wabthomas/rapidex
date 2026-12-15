import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { resolveDispute } from "@/lib/services/disputes";

const schema = z.object({
  resolution: z.string().trim().min(5).max(4000),
  outcome: z.enum(["RESOLVED", "REJECTED"]),
});

/** POST /api/admin/disputes/[disputeId]/resolve — clôture un litige documentée. */
export async function POST(req: Request, ctx: { params: Promise<{ disputeId: string }> }) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const { actor, ctx: adminCtx } = await adminGuard(req, {
      permission: "disputes.manage",
      mutate: true,
    });
    const { disputeId } = await ctx.params;
    await resolveDispute({
      ctx: adminCtx,
      actor,
      disputeId,
      resolution: input.resolution,
      outcome: input.outcome,
    });
    return { success: true };
  });
}
