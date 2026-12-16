import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, notFound } from "@/lib/services/errors";
import { logAudit } from "@/lib/services/audit";

const schema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().trim().max(1000).optional(),
});

/** POST /api/admin/kyc/[kycId]/decision — approbation / rejet d'identité. */
export async function POST(req: Request, ctx: { params: Promise<{ kycId: string }> }) {
  return apiHandler(async () => {
    const input = schema.parse(await readJson(req));
    const { actor, ctx: adminCtx } = await adminGuard(req, { permission: "kyc.review", mutate: true });
    const { kycId } = await ctx.params;

    if (input.decision === "REJECTED" && (input.reason ?? "").trim().length < 5) {
      throw badRequest("Motif de rejet obligatoire (5 caractères min)");
    }

    const supabase = createAdminClient();
    const { data: kyc, error } = await supabase
      .from("identity_verifications")
      .select("id, user_id, status")
      .eq("id", kycId)
      .maybeSingle();
    if (error || !kyc) throw notFound("Dossier KYC introuvable");
    if (kyc.status !== "PENDING") throw badRequest("Dossier déjà traité");

    const { error: upErr } = await supabase
      .from("identity_verifications")
      .update({
        status: input.decision,
        decision_reason: input.reason?.trim() || null,
        reviewed_by: adminCtx.adminId,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", kycId);
    if (upErr) throw badRequest("Mise à jour impossible");

    await supabase.from("users").update({ kyc_status: input.decision }).eq("id", kyc.user_id);

    await logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: `kyc.${input.decision.toLowerCase()}`,
      entityType: "identity_verifications",
      entityId: kycId,
      data: { userId: kyc.user_id, reason: input.reason ?? null },
    });

    return { status: input.decision };
  });
}
