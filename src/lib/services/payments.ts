import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, conflict, fromPostgresError, forbidden } from "@/lib/services/errors";
import { sha256Hex } from "@/lib/domain/sha256";
import { getOrderOrFail, transitionOrder } from "@/lib/services/orders";
import { notifyUser } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import type { Actor } from "@/lib/types/db";

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_SIZE = 5 * 1024 * 1024;

/** Vérifie la signature binaire réelle du fichier (anti-fichier malveillant). */
export function validateImageBytes(bytes: Uint8Array, mime: string): void {
  const isJpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes.length > 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isWebp =
    bytes.length > 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  if (mime === "image/jpeg" && !isJpeg) throw badRequest("Le fichier n'est pas un JPEG valide");
  if (mime === "image/png" && !isPng) throw badRequest("Le fichier n'est pas un PNG valide");
  if (mime === "image/webp" && !isWebp) throw badRequest("Le fichier n'est pas un WEBP valide");
  if (!isJpeg && !isPng && !isWebp) throw badRequest("Format de fichier non reconnu");
}

export interface SubmissionInput {
  actor: Actor;
  reference: string;
  senderNumber: string;
  senderName?: string | null;
  transactionReference: string;
  paidAt: string;
  declaredAmount: string;
  file: { bytes: Uint8Array; filename: string; contentType: string };
}

/**
 * Déclaration de paiement (étape 4) :
 *  - validation du justificatif (type, taille, signature binaire)
 *  - empreinte SHA-256 → détection de capture réutilisée
 *  - upload dans le bucket privé
 *  - soumission active unique + transition PAYMENT_PENDING → PAYMENT_SUBMITTED
 */
export async function submitPayment(input: SubmissionInput): Promise<{ submissionId: string }> {
  const { actor } = input;
  const supabase = createAdminClient();

  const order = await getOrderOrFail(input.reference);
  if (order.user_id !== actor.id) throw forbidden();

  if (order.side === "SELL") {
    throw badRequest("Commande VENTE : déclarez le dépôt crypto avec le formulaire de dépôt");
  }
  if (order.status !== "PAYMENT_PENDING" && order.status !== "PAYMENT_SUBMITTED") {
    throw conflict(
      "INVALID_STATE",
      `Dépôt de preuve impossible pour une commande au statut ${order.status}`,
    );
  }

  // --- Validation du fichier ---
  const { bytes, contentType } = input.file;
  if (!ALLOWED_MIME.has(contentType)) {
    throw badRequest("Format accepté : JPG, JPEG, PNG ou WEBP");
  }
  if (bytes.length === 0) throw badRequest("Fichier vide");
  if (bytes.length > MAX_SIZE) throw badRequest("Fichier trop volumineux (5 Mo maximum)");
  validateImageBytes(bytes, contentType);

  const sha = sha256Hex(bytes);

  // --- Détection de capture déjà utilisée sur une AUTRE commande ---
  const { data: sameHash } = await supabase
    .from("payment_proofs")
    .select("id, submission_id, payment_submissions!inner(order_id)")
    .eq("sha256", sha)
    .limit(5);
  const otherOrder = (sameHash ?? []).find((p) => {
    const emb = p.payment_submissions as unknown as { order_id: string } | null;
    return emb !== null && emb !== undefined && emb.order_id !== order.id;
  });
  if (otherOrder) {
    await logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "payment.proof_duplicate_blocked",
      entityType: "exchange_orders",
      entityId: order.id,
      data: { reference: order.reference, sha256: sha },
    });
    throw conflict(
      "DUPLICATE_PROOF",
      "Cette image a déjà été utilisée sur une autre commande. Utilisez une capture unique du transfert.",
    );
  }

  // --- Upload privé ---
  const ext = contentType === "image/jpeg" ? "jpg" : contentType === "image/png" ? "png" : "webp";
  const storagePath = `${actor.id}/${order.reference}/${crypto.randomUUID()}.${ext}`;
  const { error: upErr } = await supabase.storage
    .from("payment-proofs")
    .upload(storagePath, bytes, { contentType, upsert: false });
  if (upErr) throw badRequest(`Upload impossible : ${upErr.message}`);

  // --- Soumission : remplace l'éventuelle soumission active (complément) ---
  const { data: active } = await supabase
    .from("payment_submissions")
    .select("id")
    .eq("order_id", order.id)
    .in("status", ["PENDING", "UNDER_REVIEW"])
    .maybeSingle();
  if (active) {
    const { error: supErr } = await supabase
      .from("payment_submissions")
      .update({ status: "SUPERSEDED", superseded_at: new Date().toISOString() })
      .eq("id", active.id);
    if (supErr) throw fromPostgresError(supErr) ?? badRequest("Remplacement impossible");
  }

  const { data: sub, error: subErr } = await supabase
    .from("payment_submissions")
    .insert({
      order_id: order.id,
      sender_number: input.senderNumber.trim(),
      sender_name: input.senderName?.trim() || null,
      transaction_reference: input.transactionReference.trim(),
      paid_at: input.paidAt,
      declared_amount: input.declaredAmount,
      currency: order.fiat_currency,
      confirmation_declared: true,
      status: "PENDING",
    })
    .select("id")
    .single();
  if (subErr) throw fromPostgresError(subErr) ?? badRequest("Enregistrement impossible");

  const { error: proofErr } = await supabase.from("payment_proofs").insert({
    submission_id: sub.id,
    storage_path: storagePath,
    original_filename: input.file.filename.slice(0, 200),
    content_type: contentType,
    size_bytes: bytes.length,
    sha256: sha,
  });
  if (proofErr) throw fromPostgresError(proofErr) ?? badRequest("Enregistrement du justificatif impossible");

  // --- Transition de statut ---
  if (order.status === "PAYMENT_PENDING") {
    await transitionOrder({ order, to: "PAYMENT_SUBMITTED", actor, comment: null });
  }

  await logAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: "payment.submitted",
    entityType: "exchange_orders",
    entityId: order.id,
    data: {
      reference: order.reference,
      declared_amount: input.declaredAmount,
      tx_ref: input.transactionReference,
    },
  });

  await notifyUser({
    userId: actor.id,
    type: "payment.submitted",
    title: "Justificatif reçu",
    body: `Votre paiement pour la commande ${order.reference} est en attente de vérification par notre équipe.`,
    data: { reference: order.reference },
    withEmail: true,
  });

  return { submissionId: sub.id };
}

/**
 * Déclaration de dépôt crypto (VENTE) :
 *  - le TXID est optionnel (l'admin vérifie sur l'explorer de toute façon)
 *  - si fourni : validé (8-128) et stocké — l'index unique de base interdit
 *    qu'un même TXID serve à deux commandes
 *  - PAYMENT_PENDING → PAYMENT_SUBMITTED
 */
export async function submitSellDeposit(params: {
  actor: Actor;
  reference: string;
  txid?: string | null;
}): Promise<void> {
  const { actor } = params;
  const supabase = createAdminClient();

  const order = await getOrderOrFail(params.reference);
  if (order.user_id !== actor.id) throw forbidden();
  if (order.side !== "SELL") {
    throw badRequest("Cette commande n'est pas une vente");
  }
  if (order.status !== "PAYMENT_PENDING" && order.status !== "PAYMENT_SUBMITTED") {
    throw conflict(
      "INVALID_STATE",
      `Déclaration de dépôt impossible pour une commande au statut ${order.status}`,
    );
  }

  const txid = params.txid?.trim() ?? "";
  if (txid) {
    if (txid.length < 8 || txid.length > 128) {
      throw badRequest("TXID invalide (8 à 128 caractères)");
    }
    const { error: txErr } = await supabase
      .from("exchange_orders")
      .update({ deposit_txid: txid })
      .eq("id", order.id)
      .is("deposit_txid", null);
    if (txErr) {
      if (txErr.code === "23505") {
        await logAudit({
          actorId: actor.id,
          actorRole: actor.role,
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
      throw fromPostgresError(txErr) ?? badRequest("Enregistrement du TXID impossible");
    }
  }

  if (order.status === "PAYMENT_PENDING") {
    await transitionOrder({ order, to: "PAYMENT_SUBMITTED", actor, comment: null });
  }

  await logAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: "sell.deposit_declared",
    entityType: "exchange_orders",
    entityId: order.id,
    data: { reference: order.reference, txid: txid || null },
  });

  await notifyUser({
    userId: actor.id,
    type: "payment.submitted",
    title: "Dépôt déclaré",
    body: `Votre dépôt pour la vente ${order.reference} est en attente de vérification par notre équipe.`,
    data: { reference: order.reference },
    withEmail: true,
  });
}
