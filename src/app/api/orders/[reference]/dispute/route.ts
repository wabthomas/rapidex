import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { resolveActor } from "@/lib/services/authz";
import { openDispute } from "@/lib/services/disputes";

const schema = z.object({
  reason: z.string().trim().min(3).max(120),
  description: z.string().trim().min(10).max(4000),
});

/** POST /api/orders/[reference]/dispute — ouverture de litige côté client. */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { reference } = await ctx.params;
    const actor = await resolveActor();
    const input = schema.parse(await readJson(req));
    const { disputeId } = await openDispute({
      actor,
      reference: reference.toUpperCase(),
      reason: input.reason,
      description: input.description,
    });
    return { disputeId, status: "DISPUTED" };
  });
}
