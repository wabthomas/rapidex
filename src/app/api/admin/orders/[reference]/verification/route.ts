import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { recordVerification, type VerificationAction } from "@/lib/services/verification";
import { assertPermission } from "@/lib/services/authz";
import type { PaymentDecision, VerificationLevel } from "@/lib/services/verification-types";

const emptyToUndef = (v: unknown) => (v === "" || v === null ? undefined : v);

const schema = z.object({
  action: z.enum(["confirm", "reject", "request_info", "flag_anomaly"]),
  level: z.enum(["DOCUMENTARY", "FINANCIAL"]),
  decision: z.enum([
    "CONFIRMED",
    "NOT_FOUND",
    "AMOUNT_MISMATCH",
    "INCONSISTENT",
    "SUSPICIOUS",
    "DUPLICATE",
    "INFO_REQUESTED",
    "REJECTED",
  ]),
  justification: z.string().trim().min(5, "Justification obligatoire (min. 5 caractères)").max(2000),
  amountReceived: z.preprocess(
    emptyToUndef,
    // BUY : fiat (2 déc. contrôlés par le service) · SELL : crypto (≤ 18 déc.)
    z.coerce.string().trim().regex(/^\d+(\.\d{1,18})?$/, "Montant reçu invalide").optional(),
  ),
  verifiedReference: z.preprocess(
    emptyToUndef,
    z.string().trim().min(3, "Référence vérifiée trop courte (min. 3 caractères)").max(60).optional(),
  ),
  depositTxid: z.preprocess(
    emptyToUndef,
    z
      .string()
      .trim()
      .min(8, "TXID trop court (8 caractères min)")
      .max(128, "TXID trop long (128 caractères max)")
      .optional(),
  ),
});

const ACTION_PERMISSION: Record<VerificationAction, string> = {
  confirm: "payments.confirm",
  reject: "payments.decide",
  request_info: "payments.decide",
  flag_anomaly: "disputes.manage",
};

/**
 * POST /api/admin/orders/[reference]/verification — décision de vérification
 * (niveau documentaire et/ou financier) avec justification obligatoire.
 */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const body = await readJson(req);
    const input = schema.parse(body);

    // Permission + TOTP exigés (mutate)
    const { actor, ctx: adminCtx } = await adminGuard(req, {
      permission: ACTION_PERMISSION[input.action],
      mutate: true,
    });

    await recordVerification({
      ctx: adminCtx,
      actor,
      reference: ctx.params ? (await ctx.params).reference.toUpperCase() : "",
      action: input.action as VerificationAction,
      level: input.level as VerificationLevel,
      decision: input.decision as PaymentDecision,
      justification: input.justification,
      amountReceived: input.amountReceived,
      verifiedReference: input.verifiedReference,
      depositTxid: input.depositTxid,
    });

    return { success: true };
  });
}
