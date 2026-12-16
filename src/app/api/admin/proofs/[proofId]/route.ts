import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { getProofSignedUrl } from "@/lib/services/verification";

/** GET /api/admin/proofs/[proofId] — URL signée du justificatif original. */
export async function GET(req: Request, ctx: { params: Promise<{ proofId: string }> }) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "payments.read" });
    const { proofId } = await ctx.params;
    const url = await getProofSignedUrl(proofId);
    return { url };
  });
}
