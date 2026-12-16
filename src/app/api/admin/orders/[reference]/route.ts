import { apiHandler } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { getOrderDetail } from "@/lib/services/orders";
import { getProofSignedUrl } from "@/lib/services/verification";
import { transitionsFrom } from "@/lib/domain/status";

/**
 * GET /api/admin/orders/[reference] — dossier complet de vérification :
 * infos client, déclaré, preuve originale (URL signée), vérifications,
 * transferts, historique et transitions possibles.
 */
export async function GET(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { actor } = await adminGuard(req, { permission: "payments.read" });
    const { reference } = await ctx.params;
    const detail = await getOrderDetail(reference.toUpperCase(), actor);

    const proofUrl =
      detail.proofs.length > 0 ? await getProofSignedUrl(detail.proofs[0].id) : null;

    const submission = detail.submissions[0] ?? null;

    // Dernier dépôt PawaPay de la commande (panneau provider)
    const { data: ppData } = await createAdminClient()
      .from("pawapay_deposits")
      .select("*")
      .eq("order_id", detail.order.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const declaredTotal = detail.submissions.reduce(
      (acc: number, s: { declared_amount: string }) => acc + Number(s.declared_amount),
      0,
    );

    return {
      order: {
        reference: detail.order.reference,
        status: detail.order.status,
        cryptoAmount: detail.order.crypto_amount,
        cryptoReceived: detail.order.crypto_received,
        walletAddress: detail.order.wallet_address,
        fiatCurrency: detail.order.fiat_currency,
        rate: detail.order.rate,
        feeAmount: detail.order.fee_amount,
        totalFiatAmount: detail.order.total_fiat_amount,
        paymentDeadline: detail.order.payment_deadline,
        createdAt: detail.order.created_at,
        receivedAt: detail.order.received_at,
        completedAt: detail.order.completed_at,
        side: detail.order.side,
        // VENTE
        payoutMomoNumber: detail.order.payout_momo_number,
        payoutMomoOperator: detail.order.payout_momo_operator,
        depositTxid: detail.order.deposit_txid,
        depositAmount: detail.order.deposit_amount,
        rateExpiresAt: detail.order.rate_expires_at,
      },
      crypto: detail.crypto && { symbol: detail.crypto.symbol, name: detail.crypto.name },
      network: detail.network && {
        code: detail.network.code,
        name: detail.network.name,
        explorerBaseUrl: detail.network.explorer_base_url,
        confirmationsRequired: detail.network.confirmations_required,
      },
      user: await loadUser(detail.order.user_id),
      submission: submission && {
        id: submission.id,
        senderNumber: submission.sender_number,
        senderName: submission.sender_name,
        transactionReference: submission.transaction_reference,
        paidAt: submission.paid_at,
        declaredAmount: submission.declared_amount,
        currency: submission.currency,
        status: submission.status,
        submittedAt: submission.submitted_at,
      },
      declaredTotal,
      proofUrl,
      proofs: detail.proofs.map((p) => ({
        id: p.id,
        contentType: p.content_type,
        sizeBytes: p.size_bytes,
        sha256: p.sha256,
        createdAt: p.created_at,
      })),
      verifications: detail.verifications.map((v) => ({
        id: v.id,
        level: v.level,
        decision: v.decision,
        justification: v.justification,
        amountReceived: v.amount_received,
        verifiedReference: v.verified_reference,
        createdAt: v.created_at,
      })),
      transfers: detail.transfers.map((t) => ({
        id: t.id,
        quantity: t.quantity,
        fromAddress: t.from_address,
        toAddress: t.to_address,
        txid: t.txid,
        status: t.status,
        confirmations: t.confirmations,
        requiredConfirmations: t.required_confirmations,
        sentAt: t.sent_at,
      })),
      history: detail.history.map((h) => ({
        fromStatus: h.from_status,
        toStatus: h.to_status,
        actorRole: h.actor_role,
        comment: h.comment,
        createdAt: h.created_at,
      })),
      allowedTransitions: transitionsFrom(detail.order.status).map((t) => ({
        to: t.to,
        permission: t.permission,
        requiresComment: t.requiresComment,
        description: t.description,
      })),
      disputes: detail.disputes,
      refunds: detail.refunds,
      pawapayDeposit: ppData
        ? {
            depositId: (ppData as { deposit_id: string }).deposit_id,
            status: (ppData as { status: string }).status,
            amount: (ppData as { amount: string }).amount,
            currency: (ppData as { currency: string }).currency,
            phoneNumber: (ppData as { phone_number: string }).phone_number,
            provider: (ppData as { provider: string | null }).provider,
            providerTransactionId: (ppData as { provider_transaction_id: string | null })
              .provider_transaction_id,
            failureReason: (ppData as { failure_reason: Record<string, unknown> | null })
              .failure_reason,
            requestedAt: (ppData as { requested_at: string }).requested_at,
            completedAt: (ppData as { completed_at: string | null }).completed_at,
          }
        : null,
      payouts: (detail.payouts ?? []).map(
        (p: {
          id: string;
          amount_fiat: string;
          currency: string;
          momo_number: string;
          momo_operator: string;
          momo_reference: string;
          status: string;
          sent_at: string | null;
          confirmed_at: string | null;
        }) => ({
          id: p.id,
          amountFiat: p.amount_fiat,
          currency: p.currency,
          momoNumber: p.momo_number,
          momoOperator: p.momo_operator,
          momoReference: p.momo_reference,
          status: p.status,
          sentAt: p.sent_at,
          confirmedAt: p.confirmed_at,
        }),
      ),
    };
  });
}

import { createAdminClient } from "@/lib/supabase/admin";

async function loadUser(userId: string) {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("users")
    .select("id, email, full_name, phone, country, kyc_status, status, created_at")
    .eq("id", userId)
    .maybeSingle();
  return data;
}
