import { apiHandler } from "@/lib/api/http";
import { notFound } from "@/lib/services/errors";
import { getOrderDetail } from "@/lib/services/orders";
import { resolveActor } from "@/lib/services/authz";
import { getSettings } from "@/lib/services/pricing";

/** GET /api/orders/[reference] — détail complet (suivi + instructions + preuves). */
export async function GET(_req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { reference } = await ctx.params;
    const actor = await resolveActor();
    try {
      const detail = await getOrderDetail(reference.toUpperCase(), actor);
      const settings = await getSettings();
      return serializeDetail(detail, settings["pawapay_enabled"] === true);
    } catch (e) {
      if (e && typeof e === "object" && "status" in e && (e as { status: number }).status === 404) {
        throw notFound(`Commande ${reference} introuvable`);
      }
      throw e;
    }
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function serializeDetail(detail: any, pawapayEnabled: boolean) {
  return {
    pawapayEnabled,
    order: {
      reference: detail.order.reference,
      status: detail.order.status,
      side: detail.order.side,
      cryptoAmount: detail.order.crypto_amount,
      cryptoReceived: detail.order.crypto_received,
      walletAddress: detail.order.wallet_address,
      walletAddressConfirmed: detail.order.wallet_address_confirmed,
      fiatCurrency: detail.order.fiat_currency,
      rate: detail.order.rate,
      feeAmount: detail.order.fee_amount,
      totalFiatAmount: detail.order.total_fiat_amount,
      paymentDeadline: detail.order.payment_deadline,
      receivedAt: detail.order.received_at,
      completedAt: detail.order.completed_at,
      createdAt: detail.order.created_at,
      updatedAt: detail.order.updated_at,
      metadata: detail.order.metadata,
      // VENTE
      payoutMomoNumber: detail.order.payout_momo_number,
      payoutMomoOperator: detail.order.payout_momo_operator,
      depositTxid: detail.order.deposit_txid,
      depositAmount: detail.order.deposit_amount,
      rateExpiresAt: detail.order.rate_expires_at,
    },
    crypto: detail.crypto && {
      symbol: detail.crypto.symbol,
      name: detail.crypto.name,
      decimals: detail.crypto.decimals,
    },
    network: detail.network && {
      code: detail.network.code,
      name: detail.network.name,
      explorerBaseUrl: detail.network.explorer_base_url,
      confirmationsRequired: detail.network.confirmations_required,
    },
    paymentAccount: detail.paymentAccount && {
      label: detail.paymentAccount.label,
      accountNumber: detail.paymentAccount.account_number,
      accountHolderName: detail.paymentAccount.account_holder_name,
      currency: detail.paymentAccount.currency,
      instructions: detail.paymentAccount.instructions,
      methodCode: detail.paymentAccount.payment_methods?.code,
      methodName: detail.paymentAccount.payment_methods?.name,
    },
    history: (detail.history ?? []).map((h: any) => ({
      fromStatus: h.from_status,
      toStatus: h.to_status,
      actorRole: h.actor_role,
      comment: h.comment,
      createdAt: h.created_at,
    })),
    submission:
      detail.submissions?.[0] && {
        senderNumber: detail.submissions[0].sender_number,
        senderName: detail.submissions[0].sender_name,
        transactionReference: detail.submissions[0].transaction_reference,
        paidAt: detail.submissions[0].paid_at,
        declaredAmount: detail.submissions[0].declared_amount,
        currency: detail.submissions[0].currency,
        status: detail.submissions[0].status,
        submittedAt: detail.submissions[0].submitted_at,
      },
    proofs: (detail.proofs ?? []).map((p: any) => ({
      id: p.id,
      contentType: p.content_type,
      sizeBytes: p.size_bytes,
      createdAt: p.created_at,
    })),
    proofUrl: detail.proofUrl,
    verifications: (detail.verifications ?? []).map((v: any) => ({
      level: v.level,
      decision: v.decision,
      justification: v.justification,
      amountReceived: v.amount_received,
      createdAt: v.created_at,
    })),
    transfers: (detail.transfers ?? []).map((t: any) => ({
      quantity: t.quantity,
      fromAddress: t.from_address,
      toAddress: t.to_address,
      txid: t.txid,
      status: t.status,
      confirmations: t.confirmations,
      requiredConfirmations: t.required_confirmations,
      sentAt: t.sent_at,
      explorerUrl: t.blockchain_transactions?.[0]?.explorer_url ?? null,
    })),
    disputes: (detail.disputes ?? []).map((d: any) => ({
      id: d.id,
      reason: d.reason,
      status: d.status,
      createdAt: d.created_at,
    })),
    refunds: (detail.refunds ?? []).map((r: any) => ({
      id: r.id,
      amount: r.amount,
      currency: r.currency,
      status: r.status,
      momoReference: r.momo_reference,
      createdAt: r.created_at,
    })),
    payouts: (detail.payouts ?? []).map((p: any) => ({
      amountFiat: p.amount_fiat,
      currency: p.currency,
      momoNumber: p.momo_number,
      momoOperator: p.momo_operator,
      momoReference: p.momo_reference,
      status: p.status,
      sentAt: p.sent_at,
      confirmedAt: p.confirmed_at,
    })),
  };
}
