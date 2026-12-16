import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, conflict, fromPostgresError } from "@/lib/services/errors";
import { getOrderOrFail, transitionOrder } from "@/lib/services/orders";
import { recordMoMoPayout } from "@/lib/services/ledger";
import { notifyUser } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import { assertPermission } from "@/lib/services/authz";
import type { Actor, AdminContext, ExchangeOrderRow } from "@/lib/types/db";

/**
 * Crédit Mobile Money d'une VENTE (crypto → MoMo du client).
 *
 *  PAYMENT_RECEIVED → [startPayout]    CRYPTO_PROCESSING   préparation
 *  CRYPTO_PROCESSING → [recordPayout]  CRYPTO_BROADCAST    MoMo envoyé
 *      (référence opérateur obligatoire = preuve d'envoi réel, jamais simulé ;
 *       écriture ledger Dr 2010 / Cr 1010 ; 1 payout actif max par commande)
 *  CRYPTO_BROADCAST → [confirmPayout]  BLOCKCHAIN_CONFIRMING → COMPLETED
 *      (crédit constaté côté client)
 *
 * Toute action exige une permission RBAC ; le TOTP est vérifié par la route.
 */

function assertSellOrder(order: ExchangeOrderRow): void {
  if (order.side !== "SELL") {
    throw badRequest("Action réservée aux commandes de vente (SELL)");
  }
}

/** Ouvre la préparation du crédit : PAYMENT_RECEIVED → CRYPTO_PROCESSING. */
export async function startPayout(params: {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
}): Promise<void> {
  assertPermission(params.ctx, "transfers.execute");
  const order = await getOrderOrFail(params.reference);
  assertSellOrder(order);
  if (order.status !== "PAYMENT_RECEIVED") {
    throw conflict(
      "INVALID_STATE",
      `Crédit impossible pour une commande au statut ${order.status}`,
    );
  }

  await transitionOrder({
    order,
    to: "CRYPTO_PROCESSING",
    actor: params.actor,
    comment: null,
  });

  await logAudit({
    actorId: params.actor.id,
    actorRole: params.actor.role,
    action: "payout.started",
    entityType: "exchange_orders",
    entityId: order.id,
    data: { reference: order.reference },
  });
}

/**
 * Enregistre le Mobile Money réellement envoyé au client.
 * La référence opérateur est la preuve : aucun crédit sans envoi effectif.
 */
export async function recordPayout(params: {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
  momoReference: string;
  sentAt?: string | null;
}): Promise<void> {
  assertPermission(params.ctx, "transfers.record");
  const order = await getOrderOrFail(params.reference);
  assertSellOrder(order);
  if (order.status !== "CRYPTO_PROCESSING") {
    throw conflict(
      "INVALID_STATE",
      `Enregistrement du crédit impossible pour une commande au statut ${order.status}`,
    );
  }

  const momoReference = params.momoReference.trim();
  if (momoReference.length < 3 || momoReference.length > 60) {
    throw badRequest("Référence opérateur Mobile Money obligatoire (3 à 60 caractères)");
  }
  if (!order.payout_momo_number || !order.payout_momo_operator) {
    throw badRequest("Numéro ou opérateur Mobile Money manquant sur la commande");
  }

  const supabase = createAdminClient();
  const { error: payErr } = await supabase.from("fiat_payouts").insert({
    order_id: order.id,
    amount_fiat: order.total_fiat_amount,
    currency: order.fiat_currency,
    momo_number: order.payout_momo_number,
    momo_operator: order.payout_momo_operator,
    momo_reference: momoReference,
    status: "BROADCAST",
    sent_by: params.ctx.adminId,
    sent_at: params.sentAt ?? new Date().toISOString(),
  });
  if (payErr) {
    if (payErr.code === "23505") {
      throw conflict(
        "PAYOUT_EXISTS",
        "Un crédit Mobile Money est déjà enregistré pour cette commande",
      );
    }
    throw fromPostgresError(payErr) ?? badRequest("Enregistrement du payout impossible");
  }

  // Écriture comptable AVANT la transition (dette client soldée, cash sorti)
  await recordMoMoPayout(order, params.actor);

  await transitionOrder({
    order,
    to: "CRYPTO_BROADCAST",
    actor: params.actor,
    comment: `Mobile Money envoyé — réf. opérateur ${momoReference}`,
  });

  await notifyUser({
    userId: order.user_id,
    type: "payment.confirmed",
    title: "Crédit Mobile Money en route",
    body: `Votre crédit de ${order.total_fiat_amount} ${order.fiat_currency} pour la vente ${order.reference} a été envoyé (réf. ${momoReference}).`,
    data: { reference: order.reference, momo_reference: momoReference },
    withEmail: true,
  });

  await logAudit({
    actorId: params.actor.id,
    actorRole: params.actor.role,
    action: "payout.recorded",
    entityType: "exchange_orders",
    entityId: order.id,
    data: {
      reference: order.reference,
      amount: order.total_fiat_amount,
      momo_reference: momoReference,
    },
  });
}

/**
 * Confirme le crédit reçu par le client → COMPLETED
 * (passe par BLOCKCHAIN_CONFIRMING = attente de confirmation opérateur).
 */
export async function confirmPayout(params: {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
  comment?: string | null;
}): Promise<void> {
  assertPermission(params.ctx, "transfers.track");
  const order = await getOrderOrFail(params.reference);
  assertSellOrder(order);
  if (order.status !== "CRYPTO_BROADCAST" && order.status !== "BLOCKCHAIN_CONFIRMING") {
    throw conflict(
      "INVALID_STATE",
      `Confirmation du crédit impossible pour une commande au statut ${order.status}`,
    );
  }

  const supabase = createAdminClient();
  const { data: payout } = await supabase
    .from("fiat_payouts")
    .select("id, momo_reference")
    .eq("order_id", order.id)
    .in("status", ["PENDING", "BROADCAST"])
    .maybeSingle();
  if (!payout) {
    throw conflict("PAYOUT_MISSING", "Aucun crédit Mobile Money enregistré pour cette commande");
  }

  const comment =
    params.comment?.trim() ||
    `Crédit confirmé — réf. opérateur ${payout.momo_reference}`;

  let current = order;
  if (current.status === "CRYPTO_BROADCAST") {
    current = await transitionOrder({
      order: current,
      to: "BLOCKCHAIN_CONFIRMING",
      actor: params.actor,
      comment,
    });
  }
  await transitionOrder({
    order: current,
    to: "COMPLETED",
    actor: params.actor,
    comment,
  });

  const { error: updErr } = await supabase
    .from("fiat_payouts")
    .update({ status: "CONFIRMED", confirmed_at: new Date().toISOString() })
    .eq("id", payout.id);
  if (updErr) throw fromPostgresError(updErr) ?? badRequest("Mise à jour du payout impossible");

  await notifyUser({
    userId: order.user_id,
    type: "payment.confirmed",
    title: "Vente terminée ✓",
    body: `Vous avez bien reçu ${order.total_fiat_amount} ${order.fiat_currency} pour la vente ${order.reference}.`,
    data: { reference: order.reference },
    withEmail: true,
  });

  await logAudit({
    actorId: params.actor.id,
    actorRole: params.actor.role,
    action: "payout.confirmed",
    entityType: "exchange_orders",
    entityId: order.id,
    data: { reference: order.reference, amount: order.total_fiat_amount },
  });
}
