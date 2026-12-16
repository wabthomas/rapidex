import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, conflict, forbidden, fromPostgresError, notFound } from "@/lib/services/errors";
import { getOrderOrFail, transitionOrder } from "@/lib/services/orders";
import { notifyUser } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import { assertPermission } from "@/lib/services/authz";
import type { Actor, AdminContext } from "@/lib/types/db";
import type { OrderStatus } from "@/lib/domain/status";

/** Statuts depuis lesquels un litige peut être ouvert. */
const DISPUTEABLE: OrderStatus[] = [
  "PAYMENT_SUBMITTED",
  "PAYMENT_UNDER_REVIEW",
  "PAYMENT_RECEIVED",
  "CRYPTO_PROCESSING",
  "CRYPTO_BROADCAST",
  "BLOCKCHAIN_CONFIRMING",
  "REJECTED",
  "COMPLETED",
];

/** Ouverture de litige (client ou admin). */
export async function openDispute(params: {
  actor: Actor;
  reference: string;
  reason: string;
  description: string;
  isAdmin?: boolean;
}): Promise<{ disputeId: string }> {
  const order = await getOrderOrFail(params.reference);
  const supabase = createAdminClient();

  const isOwner = order.user_id === params.actor.id;
  if (!isOwner && !params.isAdmin) throw forbidden();

  if (!DISPUTEABLE.includes(order.status)) {
    throw conflict(
      "INVALID_STATE",
      `Litige impossible pour une commande au statut ${order.status}`,
    );
  }

  const reason = params.reason.trim();
  const description = params.description.trim();
  if (reason.length < 3 || description.length < 10) {
    throw badRequest("Motif (3+ car.) et description (10+ car.) obligatoires");
  }

  const { data: dispute, error } = await supabase
    .from("disputes")
    .insert({
      order_id: order.id,
      user_id: order.user_id,
      reason,
      description,
      status: "OPEN",
      created_by: params.actor.id,
    })
    .select("id")
    .single();
  if (error) {
    const mapped = fromPostgresError(error);
    if (mapped?.code === "DISPUTE_EXISTS") throw mapped;
    throw mapped ?? badRequest("Ouverture du litige impossible");
  }

  await transitionOrder({
    order,
    to: "DISPUTED",
    actor: params.actor,
    comment: `Litige ouvert — ${reason} : ${description}`,
  });

  await logAudit({
    actorId: params.actor.id,
    actorRole: params.actor.role,
    action: "dispute.opened",
    entityType: "exchange_orders",
    entityId: order.id,
    data: { reference: order.reference, reason },
  });

  return { disputeId: dispute.id };
}

/** Clôture d'un litige par un admin (résolution documentée). */
export async function resolveDispute(params: {
  ctx: AdminContext;
  actor: Actor;
  disputeId: string;
  resolution: string;
  outcome: "RESOLVED" | "REJECTED";
}): Promise<void> {
  assertPermission(params.ctx, "disputes.manage");
  const supabase = createAdminClient();
  const resolution = params.resolution.trim();
  if (resolution.length < 5) throw badRequest("Résolution documentée obligatoire");

  const { data: dispute, error } = await supabase
    .from("disputes")
    .select("*, exchange_orders!inner(reference, status, user_id)")
    .eq("id", params.disputeId)
    .maybeSingle();
  if (error || !dispute) throw notFound("Litige introuvable");

  const orderRef = (dispute.exchange_orders as unknown as { reference: string }).reference;
  const orderStatus = (dispute.exchange_orders as unknown as { status: OrderStatus }).status;

  const { error: upErr } = await supabase
    .from("disputes")
    .update({
      status: params.outcome,
      resolution,
      resolved_by: params.ctx.adminId,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", params.disputeId);
  if (upErr) throw fromPostgresError(upErr) ?? badRequest("Mise à jour impossible");

  // Sortie du statut DISPUTED selon l'issue documentée
  if (orderStatus === "DISPUTED") {
    const order = await getOrderOrFail(orderRef);
    const target: OrderStatus =
      params.outcome === "REJECTED" ? "REFUND_PENDING" : "CRYPTO_PROCESSING";
    // REFUND_PENDING n'est pas accessible depuis DISPUTED→? si : si si
    await transitionOrder({ order, to: target, actor: params.actor, comment: resolution });
  }

  await logAudit({
    actorId: params.actor.id,
    actorRole: params.actor.role,
    action: `dispute.${params.outcome.toLowerCase()}`,
    entityType: "disputes",
    entityId: params.disputeId,
    data: { reference: orderRef, resolution },
  });
}

/** Demande de remboursement (superviseur). */
export async function requestRefund(params: {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
  reason: string;
  amount?: string;
}): Promise<{ refundId: string }> {
  assertPermission(params.ctx, "refunds.request");
  const order = await getOrderOrFail(params.reference);
  const supabase = createAdminClient();

  const reason = params.reason.trim();
  if (reason.length < 5) throw badRequest("Motif de remboursement obligatoire");

  const amount = params.amount?.trim() || order.total_fiat_amount;
  if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0) {
    throw badRequest("Montant de remboursement invalide");
  }

  const { data: refund, error } = await supabase
    .from("refunds")
    .insert({
      order_id: order.id,
      dispute_id: null,
      amount,
      currency: order.fiat_currency,
      reason,
      status: "PENDING",
      requested_by: params.actor.adminId ?? params.actor.id,
    })
    .select("id")
    .single();
  if (error) {
    const mapped = fromPostgresError(error);
    if (mapped?.code === "REFUND_EXISTS") throw mapped;
    throw mapped ?? badRequest("Demande de remboursement impossible");
  }

  if (order.status !== "REFUND_PENDING") {
    await transitionOrder({ order, to: "REFUND_PENDING", actor: params.actor, comment: reason });
  }

  await logAudit({
    actorId: params.actor.id,
    actorRole: params.actor.role,
    action: "refund.requested",
    entityType: "refunds",
    entityId: refund.id,
    data: { reference: order.reference, amount },
  });

  return { refundId: refund.id };
}

/** Exécution d'un remboursement (superviseur) — REFUND_PENDING → REFUNDED. */
export async function executeRefund(params: {
  ctx: AdminContext;
  actor: Actor;
  refundId: string;
  momoReference: string;
}): Promise<void> {
  assertPermission(params.ctx, "refunds.execute");
  const supabase = createAdminClient();

  const { data: refund, error } = await supabase
    .from("refunds")
    .select("*")
    .eq("id", params.refundId)
    .maybeSingle();
  if (error || !refund) throw notFound("Remboursement introuvable");
  if (refund.status !== "PENDING") throw conflict("INVALID_STATE", "Remboursement déjà traité");

  const momoRef = params.momoReference.trim();
  if (momoRef.length < 3) throw badRequest("Référence Mobile Money du remboursement obligatoire");

  const { error: upErr } = await supabase
    .from("refunds")
    .update({
      status: "COMPLETED",
      momo_reference: momoRef,
      approved_by: params.ctx.adminId,
      approved_at: new Date().toISOString(),
      processed_at: new Date().toISOString(),
    })
    .eq("id", params.refundId);
  if (upErr) throw fromPostgresError(upErr) ?? badRequest("Mise à jour impossible");

  const order = await getOrderOrFail(refund.order_id);
  if (order.status === "REFUND_PENDING") {
    await transitionOrder({
      order,
      to: "REFUNDED",
      actor: params.actor,
      comment: `Remboursement effectué — réf. ${momoRef}`,
    });
  }

  await notifyUser({
    userId: order.user_id,
    type: "refund.completed",
    title: "Remboursement effectué",
    body: `Votre remboursement de ${refund.amount} ${refund.currency} (commande ${order.reference}) a été effectué. Réf. ${momoRef}`,
    data: { reference: order.reference, momo_reference: momoRef },
    withEmail: true,
  });

  await logAudit({
    actorId: params.actor.id,
    actorRole: params.actor.role,
    action: "refund.executed",
    entityType: "refunds",
    entityId: params.refundId,
    data: { reference: order.reference, amount: refund.amount, momo_reference: momoRef },
  });
}
