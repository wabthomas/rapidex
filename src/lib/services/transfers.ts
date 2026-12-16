import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, conflict, forbidden, fromPostgresError, notFound } from "@/lib/services/errors";
import { validateWalletAddress } from "@/lib/domain/wallet";
import { getOrderOrFail, transitionOrder } from "@/lib/services/orders";
import { recordCryptoSent } from "@/lib/services/ledger";
import { notifyUser } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import { assertPermission } from "@/lib/services/authz";
import type { Actor, AdminContext, CryptoTransferRow } from "@/lib/types/db";

/**
 * Centre d'exécution crypto.
 *
 * Règles :
 *  - aucun envoi sans paiement confirmé (statut PAYMENT_RECEIVED)
 *  - le destinataire doit correspondre à l'adresse confirmée de la commande
 *  - la quantité doit correspondre au montant exact promis
 *  - TXID unique en base (réutilisation bloquée)
 */

/** PAYMENT_RECEIVED → CRYPTO_PROCESSING (démarrage opérateur). */
export async function startProcessing(params: {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
}): Promise<void> {
  assertPermission(params.ctx, "transfers.execute");
  const order = await getOrderOrFail(params.reference);
  if (order.status !== "PAYMENT_RECEIVED") {
    throw conflict(
      "INVALID_STATE",
      "Seules les commandes au paiement confirmé peuvent être exécutées",
    );
  }
  await transitionOrder({ order, to: "CRYPTO_PROCESSING", actor: params.actor, comment: null });
  await notifyUser({
    userId: order.user_id,
    type: "crypto.processing",
    title: "Transfert en préparation",
    body: `Votre transfert crypto pour la commande ${order.reference} est en cours de préparation.`,
    data: { reference: order.reference },
  });
}

export interface RecordTransferInput {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
  txid: string;
  fromAddress: string;
  toAddress: string;
  quantity: string;
  sentAt?: string;
}

/**
 * Enregistre le transfert effectué (étape 7) :
 * contrôle de cohérence (TXID, réseau, destinataire, montant) puis
 * CRYPTO_PROCESSING → CRYPTO_BROADCAST + écriture ledger + notification.
 */
export async function recordTransfer(input: RecordTransferInput): Promise<{ transferId: string }> {
  assertPermission(input.ctx, "transfers.record");
  const order = await getOrderOrFail(input.reference);
  const supabase = createAdminClient();

  if (order.status !== "CRYPTO_PROCESSING") {
    throw conflict(
      "INVALID_STATE",
      `Enregistrement impossible (statut ${order.status}) — démarrez d'abord l'exécution`,
    );
  }

  const network = await supabase
    .from("blockchain_networks")
    .select("*")
    .eq("id", order.network_id)
    .single();
  if (network.error || !network.data) throw notFound("Réseau introuvable");
  const net = network.data;

  // --- Contrôles de cohérence ---
  const txid = input.txid.trim();
  if (txid.length < 8 || txid.length > 128) throw badRequest("TXID invalide (8 à 128 caractères)");

  const toCheck = validateWalletAddress(net.code, input.toAddress);
  if (!toCheck.valid) throw badRequest(`Adresse destinataire invalide : ${toCheck.reason}`);
  const sameAddress =
    toCheck.normalized.toLowerCase() === order.wallet_address.trim().toLowerCase();
  if (!sameAddress) {
    throw badRequest(
      "L'adresse destinataire ne correspond pas à l'adresse confirmée de la commande",
    );
  }

  const fromCheck = validateWalletAddress(net.code, input.fromAddress);
  if (!fromCheck.valid) throw badRequest(`Adresse expéditrice invalide : ${fromCheck.reason}`);

  const qty = input.quantity.trim();
  if (!/^\d+(\.\d{1,18})?$/.test(qty) || Number(qty) <= 0) {
    throw badRequest("Quantité transférée invalide");
  }
  if (Number(qty) !== Number(order.crypto_received)) {
    throw badRequest(
      `La quantité doit être exactement ${order.crypto_received} (montant promis au client)`,
    );
  }

  const { data: dupTx } = await supabase
    .from("crypto_transfers")
    .select("id")
    .eq("txid_norm", txid.toLowerCase())
    .maybeSingle();
  if (dupTx) throw conflict("TXID_ALREADY_USED", "Ce TXID est déjà enregistré");

  // --- Insertion du transfert ---
  const { data: transfer, error } = await supabase
    .from("crypto_transfers")
    .insert({
      order_id: order.id,
      crypto_id: order.crypto_id,
      network_id: order.network_id,
      quantity: qty,
      from_address: fromCheck.normalized,
      to_address: toCheck.normalized,
      txid,
      status: "BROADCAST",
      sent_by: input.ctx.adminId,
      sent_at: input.sentAt ?? new Date().toISOString(),
      confirmations: 0,
      required_confirmations: net.confirmations_required,
    })
    .select("id")
    .single();
  if (error) throw fromPostgresError(error) ?? badRequest("Enregistrement du transfert impossible");

  // --- Transaction blockchain pour le suivi ---
  const { error: bctxErr } = await supabase.from("blockchain_transactions").insert({
    transfer_id: transfer.id,
    txid,
    network_id: order.network_id,
    confirmations: 0,
    required_confirmations: net.confirmations_required,
    status: "SEEN",
    explorer_url: `${net.explorer_base_url}${txid}`,
    last_checked_at: new Date().toISOString(),
  });
  if (bctxErr) throw fromPostgresError(bctxErr) ?? badRequest("Enregistrement blockchain impossible");

  // --- Transition + ledger + notification ---
  await transitionOrder({ order, to: "CRYPTO_BROADCAST", actor: input.actor, comment: null });
  await recordCryptoSent(order, qty, input.actor);

  await notifyUser({
    userId: order.user_id,
    type: "crypto.sent",
    title: "Cryptomonnaies envoyées ✓",
    body: `${qty} ont été envoyés pour la commande ${order.reference}. Suivez les confirmations réseau.`,
    data: { reference: order.reference, txid, quantity: qty },
    withEmail: true,
  });

  await logAudit({
    actorId: input.actor.id,
    actorRole: input.actor.role,
    action: "transfer.recorded",
    entityType: "exchange_orders",
    entityId: order.id,
    data: { reference: order.reference, txid, quantity: qty, network: net.code },
  });

  return { transferId: transfer.id };
}

export interface TrackInput {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
  confirmations: number;
}

/**
 * Suivi des confirmations (étape 8) :
 *  - CRYPTO_BROADCAST → BLOCKCHAIN_CONFIRMING (transaction vue)
 *  - confirmations ≥ requis → transfert CONFIRMED, commande COMPLETED
 * Les confirmations sont saisies par l'opérateur d'après le réseau ;
 * un worker d'observation blockchain les automatisera (voir architecture).
 */
export async function trackConfirmations(input: TrackInput): Promise<{ completed: boolean }> {
  assertPermission(input.ctx, "transfers.track");
  const order = await getOrderOrFail(input.reference);
  const supabase = createAdminClient();

  if (order.status !== "CRYPTO_BROADCAST" && order.status !== "BLOCKCHAIN_CONFIRMING") {
    throw conflict("INVALID_STATE", "Suivi impossible pour cette commande");
  }

  const { data: transfer } = await supabase
    .from("crypto_transfers")
    .select("*")
    .eq("order_id", order.id)
    .eq("status", "BROADCAST")
    .maybeSingle();
  if (!transfer) throw notFound("Transfert en attente introuvable");

  const confs = Math.max(0, Math.floor(input.confirmations));
  const required = transfer.required_confirmations;

  const { error: upErr } = await supabase
    .from("crypto_transfers")
    .update({
      confirmations: confs,
      ...(confs >= required ? { status: "CONFIRMED" as const } : {}),
    })
    .eq("id", transfer.id);
  if (upErr) throw fromPostgresError(upErr) ?? badRequest("Mise à jour impossible");

  const { error: bErr } = await supabase
    .from("blockchain_transactions")
    .update({
      confirmations: confs,
      status: confs >= required ? ("CONFIRMED" as const) : ("CONFIRMING" as const),
      last_checked_at: new Date().toISOString(),
    })
    .eq("transfer_id", transfer.id);
  if (bErr) throw fromPostgresError(bErr) ?? badRequest("Mise à jour blockchain impossible");

  // Étape intermédiaire : la transaction est vue par le réseau
  if (order.status === "CRYPTO_BROADCAST") {
    await transitionOrder({
      order,
      to: "BLOCKCHAIN_CONFIRMING",
      actor: input.actor,
      comment: `${confs}/${required} confirmations observées`,
    });
  }

  if (confs >= required) {
    const fresh = await getOrderOrFail(order.reference);
    await transitionOrder({ order: fresh, to: "COMPLETED", actor: input.actor, comment: null });
    await notifyUser({
      userId: order.user_id,
      type: "order.completed",
      title: "Transaction terminée ✓",
      body: `Votre commande ${order.reference} est terminée. ${order.crypto_received} ont été livrés sur votre portefeuille.`,
      data: { reference: order.reference, txid: transfer.txid },
      withEmail: true,
    });
    await logAudit({
      actorId: input.actor.id,
      actorRole: input.actor.role,
      action: "order.completed",
      entityType: "exchange_orders",
      entityId: order.id,
      data: { reference: order.reference, confirmations: confs },
    });
    return { completed: true };
  }

  return { completed: false };
}

/** File d'exécution : commandes prêtes pour l'envoi crypto. */
export async function listExecutionQueue(): Promise<
  Array<Record<string, unknown>>
> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("exchange_orders")
    .select(
      "*, cryptocurrencies!inner(symbol), blockchain_networks!inner(code, confirmations_required), users!inner(email, full_name)",
    )
    .in("status", ["PAYMENT_RECEIVED", "CRYPTO_PROCESSING", "CRYPTO_BROADCAST", "BLOCKCHAIN_CONFIRMING"])
    .order("received_at", { ascending: true, nullsFirst: false });
  if (error) throw fromPostgresError(error) ?? badRequest("File d'exécution impossible");

  return (data ?? []).map((r) => {
    const row = r as unknown as {
      cryptocurrencies: { symbol: string };
      blockchain_networks: { code: string; confirmations_required: number };
      users: { email: string; full_name: string | null };
    };
    return {
      ...(r as object),
      crypto_symbol: row.cryptocurrencies.symbol,
      network_code: row.blockchain_networks.code,
      confirmations_required: row.blockchain_networks.confirmations_required,
      user_email: row.users.email,
      user_name: row.users.full_name,
    };
  });
}

/** Récupère le dernier transfert d'une commande. */
export async function getLatestTransfer(orderId: string): Promise<CryptoTransferRow | null> {
  const supabase = createAdminClient();
  const { data } = await supabase
    .from("crypto_transfers")
    .select("*")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as CryptoTransferRow | null) ?? null;
}

export function assertNotSimpleUser(actor: Actor): void {
  if (actor.role === "USER") throw forbidden("Réservé à l'équipe d'exécution");
}
