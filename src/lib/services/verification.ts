import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, conflict, forbidden, fromPostgresError } from "@/lib/services/errors";
import { getOrderOrFail, transitionOrder } from "@/lib/services/orders";
import { recordCryptoReceivedSell, recordOrderSale } from "@/lib/services/ledger";
import { notifyUser } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import { assertPermission } from "@/lib/services/authz";
import type { Actor, AdminContext } from "@/lib/types/db";
import type { PaymentDecision, VerificationLevel } from "@/lib/services/verification-types";

export type { PaymentDecision, VerificationLevel };

export type VerificationAction = "confirm" | "reject" | "request_info" | "flag_anomaly";

export interface VerificationInput {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
  action: VerificationAction;
  level: VerificationLevel;
  decision: PaymentDecision;
  justification: string;
  /** BUY : montant fiat reçu (2 déc.) · SELL : montant crypto reçu (≤18 déc.) */
  amountReceived?: string;
  /** BUY : référence Mobile Money vérifiée */
  verifiedReference?: string;
  /** SELL : TXID du dépôt vérifié sur l'explorer (si le client ne l'a pas déclaré) */
  depositTxid?: string;
}

const ACTION_PERMISSION: Record<VerificationAction, string> = {
  confirm: "payments.confirm",
  reject: "payments.decide",
  request_info: "payments.decide",
  flag_anomaly: "disputes.manage",
};

/** Ouvre le dossier : PAYMENT_SUBMITTED → PAYMENT_UNDER_REVIEW. */
export async function startReview(params: {
  ctx: AdminContext;
  actor: Actor;
  reference: string;
}): Promise<void> {
  assertPermission(params.ctx, "payments.review");
  const order = await getOrderOrFail(params.reference);
  if (order.status !== "PAYMENT_SUBMITTED") {
    throw conflict("INVALID_STATE", "Cette commande n'est pas en attente de vérification");
  }
  await transitionOrder({ order, to: "PAYMENT_UNDER_REVIEW", actor: params.actor, comment: null });

  await notifyUser({
    userId: order.user_id,
    type: "payment.under_review",
    title: "Vérification en cours",
    body: `Votre paiement pour la commande ${order.reference} est en cours de vérification.`,
    data: { reference: order.reference },
  });
}

/**
 * Enregistre une décision de vérification (documentaire ou financière)
 * et applique la transition associée.
 *
 * - confirm (FINANCIAL) : contrôle de non-réutilisation de la référence
 *   (payment_claims, unique), écriture ledger, transition → PAYMENT_RECEIVED
 * - reject : → REJECTED
 * - request_info : → PAYMENT_SUBMITTED (complément demandé)
 * - flag_anomaly : → DISPUTED
 */
export async function recordVerification(input: VerificationInput): Promise<void> {
  const perm = ACTION_PERMISSION[input.action];
  assertPermission(input.ctx, perm);

  const order = await getOrderOrFail(input.reference);
  const supabase = createAdminClient();

  const justification = input.justification.trim();
  if (justification.length < 5) {
    throw badRequest("Une justification d'au moins 5 caractères est obligatoire");
  }

  if (input.action === "confirm") {
    if (input.level !== "FINANCIAL" || input.decision !== "CONFIRMED") {
      throw badRequest("La confirmation exige le niveau FINANCIAL et la décision CONFIRMED");
    }
  }

  // Statuts autorisés selon l'action
  const allowed: Record<VerificationAction, string[]> = {
    confirm: ["PAYMENT_UNDER_REVIEW"],
    reject: ["PAYMENT_UNDER_REVIEW"],
    request_info: ["PAYMENT_UNDER_REVIEW"],
    flag_anomaly: ["PAYMENT_SUBMITTED", "PAYMENT_UNDER_REVIEW", "PAYMENT_RECEIVED"],
  };
  if (!allowed[input.action].includes(order.status)) {
    throw conflict(
      "INVALID_STATE",
      `Action ${input.action} impossible pour une commande au statut ${order.status}`,
    );
  }

  // Soumission active
  const { data: submission } = await supabase
    .from("payment_submissions")
    .select("id, transaction_reference, declared_amount, status")
    .eq("order_id", order.id)
    .in("status", ["PENDING", "UNDER_REVIEW", "ACCEPTED"])
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (input.action === "confirm" && order.side !== "SELL") {
    const amount = input.amountReceived?.trim();
    if (!amount || !/^\d+(\.\d{1,2})?$/.test(amount)) {
      throw badRequest("Montant réellement reçu obligatoire (2 décimales max)");
    }
    const received = Number(amount);
    const expected = Number(order.total_fiat_amount);
    if (received < expected) {
      throw badRequest(
        "Montant reçu inférieur au montant attendu — utilisez la décision AMOUNT_MISMATCH",
      );
    }

    // Contrôle de non-réutilisation de la référence Mobile Money
    const norm = (input.verifiedReference ?? submission?.transaction_reference ?? "")
      .trim()
      .toLowerCase();
    if (norm.length < 3) throw badRequest("Référence Mobile Money vérifiée obligatoire");

    const { error: claimErr } = await supabase.from("payment_claims").insert({
      order_id: order.id,
      submission_id: submission?.id ?? null,
      reference_norm: norm,
      claimed_by: input.ctx.adminId,
    });
    if (claimErr) {
      const mapped = fromPostgresError(claimErr);
      if (mapped && (mapped.code === "PAYMENT_ALREADY_USED" || claimErr.code === "23505")) {
        await logAudit({
          actorId: input.actor.id,
          actorRole: input.actor.role,
          action: "payment.duplicate_reference_blocked",
          entityType: "exchange_orders",
          entityId: order.id,
          data: { reference: order.reference, tx_ref: norm },
        });
        throw conflict(
          "PAYMENT_ALREADY_USED",
          "Cette référence de paiement est déjà utilisée sur une autre commande",
        );
      }
      throw mapped ?? badRequest("Enregistrement de la réclamation impossible");
    }
  }

  // --- VENTE : contrôle du dépôt on-chain avant toute confirmation ---
  let sellTxid: string | null = null;
  if (input.action === "confirm" && order.side === "SELL") {
    const amount = input.amountReceived?.trim();
    if (!amount || !/^\d+(\.\d{1,18})?$/.test(amount)) {
      throw badRequest("Montant crypto reçu obligatoire (jusqu'à 18 décimales)");
    }
    const received = Number(amount);
    const expected = Number(order.crypto_amount);
    if (!Number.isFinite(received) || received <= 0) {
      throw badRequest("Montant crypto reçu invalide");
    }
    if (received < expected) {
      throw badRequest(
        "Montant crypto reçu inférieur au montant attendu — utilisez la décision AMOUNT_MISMATCH",
      );
    }
    const txid = (order.deposit_txid ?? input.depositTxid ?? "").trim();
    if (txid.length < 8 || txid.length > 128) {
      throw badRequest(
        "TXID du dépôt obligatoire (vérifié sur l'explorer) pour confirmer une vente",
      );
    }
    const { error: depErr } = await supabase
      .from("exchange_orders")
      .update({ deposit_txid: txid, deposit_amount: amount })
      .eq("id", order.id);
    if (depErr) {
      if (depErr.code === "23505") {
        await logAudit({
          actorId: input.actor.id,
          actorRole: input.actor.role,
          action: "sell.deposit_txid_duplicate_blocked",
          entityType: "exchange_orders",
          entityId: order.id,
          data: { reference: order.reference, txid },
        });
        throw conflict(
          "PAYMENT_ALREADY_USED",
          "Ce TXID est déjà associé à une autre commande",
        );
      }
      throw fromPostgresError(depErr) ?? badRequest("Enregistrement du dépôt impossible");
    }
    sellTxid = txid;
  }

  // Montant journalisé : fiat (BUY) ou valeur fiat du dépôt crypto (SELL,
  // colonne numeric(18,2)) — le montant crypto exact reste sur deposit_amount.
  const recordAmount =
    input.action === "confirm"
      ? order.side === "SELL"
        ? (Number(order.total_fiat_amount) + Number(order.fee_amount)).toFixed(2)
        : input.amountReceived
      : null;

  // Enregistrement de la vérification (historique permanent)
  const { error: verifErr } = await supabase.from("payment_verifications").insert({
    order_id: order.id,
    submission_id: submission?.id ?? null,
    admin_id: input.ctx.adminId,
    level: input.level,
    decision: input.decision,
    justification,
    amount_received: recordAmount,
    verified_reference:
      input.action === "confirm"
        ? order.side === "SELL"
          ? sellTxid
          : input.verifiedReference?.trim() ?? null
        : null,
  });
  if (verifErr) throw fromPostgresError(verifErr) ?? badRequest("Enregistrement impossible");

  // Mise à jour du statut de la soumission
  if (submission) {
    const subStatus =
      input.action === "confirm"
        ? "ACCEPTED"
        : input.action === "request_info"
          ? "SUPERSEDED"
          : input.action === "reject"
            ? "REJECTED"
            : submission.status;
    const { error: subErr } = await supabase
      .from("payment_submissions")
      .update({
        status: subStatus,
        ...(subStatus === "SUPERSEDED" ? { superseded_at: new Date().toISOString() } : {}),
      })
      .eq("id", submission.id);
    if (subErr) throw fromPostgresError(subErr) ?? badRequest("Mise à jour de soumission impossible");
  }

  // Transition + effets de bord
  if (input.action === "confirm") {
    if (order.side === "SELL") {
      // Écriture comptable : réception du dépôt crypto (dette fiats au client)
      await recordCryptoReceivedSell(order, input.actor);
      await transitionOrder({
        order,
        to: "PAYMENT_RECEIVED",
        actor: input.actor,
        comment: justification,
      });
      await notifyUser({
        userId: order.user_id,
        type: "payment.confirmed",
        title: "Dépôt crypto confirmé ✓",
        body: `Nous avons bien reçu votre dépôt pour la vente ${order.reference}. Le crédit Mobile Money va être préparé.`,
        data: { reference: order.reference, amount_received: order.crypto_amount },
        withEmail: true,
      });
    } else {
      // Écriture comptable AVANT l'ouverture de la voie crypto
      await recordOrderSale(order, input.amountReceived!, input.actor);
      await transitionOrder({
        order,
        to: "PAYMENT_RECEIVED",
        actor: input.actor,
        comment: justification,
      });
      await notifyUser({
        userId: order.user_id,
        type: "payment.confirmed",
        title: "Paiement confirmé ✓",
        body: `Nous avons bien reçu votre paiement pour la commande ${order.reference}. Le transfert crypto va être préparé.`,
        data: { reference: order.reference, amount_received: input.amountReceived },
        withEmail: true,
      });
    }
  } else if (input.action === "reject") {
    await transitionOrder({ order, to: "REJECTED", actor: input.actor, comment: justification });
    await notifyUser({
      userId: order.user_id,
      type: "payment.rejected",
      title: order.side === "SELL" ? "Vente rejetée" : "Paiement rejeté",
      body: `${order.side === "SELL" ? "Votre vente" : "Votre paiement"} pour la commande ${order.reference} ${order.side === "SELL" ? "a été rejetée" : "a été rejeté"}. Motif : ${justification}`,
      data: { reference: order.reference, decision: input.decision },
      withEmail: true,
    });
  } else if (input.action === "request_info") {
    await transitionOrder({ order, to: "PAYMENT_SUBMITTED", actor: input.actor, comment: justification });
    await notifyUser({
      userId: order.user_id,
      type: "payment.info_requested",
      title: "Informations complémentaires requises",
      body: `Pour la commande ${order.reference} : ${justification}`,
      data: { reference: order.reference },
      withEmail: true,
    });
  } else {
    await transitionOrder({ order, to: "DISPUTED", actor: input.actor, comment: justification });
    await notifyUser({
      userId: order.user_id,
      type: "payment.rejected",
      title: "Anomalie signalée",
      body: `Une anomalie a été détectée sur la commande ${order.reference}. Motif : ${justification}`,
      data: { reference: order.reference, decision: input.decision },
      withEmail: true,
    });
  }

  await logAudit({
    actorId: input.actor.id,
    actorRole: input.actor.role,
    action: `payment.${input.action}`,
    entityType: "exchange_orders",
    entityId: order.id,
    data: {
      reference: order.reference,
      level: input.level,
      decision: input.decision,
      amount_received: input.amountReceived ?? null,
      justification,
    },
  });
}

/** URL signée courte durée d'un justificatif (admin). */
export async function getProofSignedUrl(proofId: string): Promise<string> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("payment_proofs")
    .select("storage_path")
    .eq("id", proofId)
    .maybeSingle();
  if (error || !data) throw badRequest("Justificatif introuvable");
  const { data: signed, error: signErr } = await supabase.storage
    .from("payment-proofs")
    .createSignedUrl(data.storage_path, 600);
  if (signErr || !signed) throw badRequest("Génération de l'URL impossible");
  return signed.signedUrl;
}

/** Garde : un acteur USER ne doit pas toucher aux vérifications. */
export function assertAdminActor(actor: Actor): void {
  if (actor.role === "USER") throw forbidden("Réservé à l'équipe administrative");
}
