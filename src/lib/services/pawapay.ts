import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, conflict, forbidden, fromPostgresError, notFound } from "@/lib/services/errors";
import { getOrderOrFail, transitionOrder } from "@/lib/services/orders";
import { notifyUser } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import { getSettings } from "@/lib/services/pricing";
import { cmpDec, parseDec } from "@/lib/domain/money";
import type { Actor, ExchangeOrderRow, PawapayDepositRow } from "@/lib/types/db";

/**
 * Paiement Mobile Money via PawaPay (Merchant API v2) — canal d'ACHAT.
 *
 *  - Le `depositId` UUIDv4 est généré et persisté AVANT l'appel provider
 *    (règle PawaPay d'idempotence / réconciliation).
 *  - Source de vérité : `GET {base}/v2/deposits/{depositId}` (re-check).
 *    Le webhook ne déclenche que le re-check ; sans réseau, seuls les
 *    callbacks pour un dépôt que NOUS avons créé, au montant exact, sont retenus.
 *  - `COMPLETED` + montant/devise conformes → PAYMENT_PENDING →
 *    PAYMENT_SUBMITTED (jamais PAYMENT_RECEIVED : la validation financière
 *    admin reste obligatoire avant tout envoi de crypto).
 *  - Secrets : variables d'environnement uniquement ; activation runtime via
 *    platform_settings.pawapay_enabled (onglet Canaux).
 */

const FINAL_STATUSES = new Set(["COMPLETED", "FAILED", "REJECTED", "NOT_FOUND"]);
const REQUEST_TIMEOUT_MS = 8000;

export interface PawapayConfig {
  baseUrl: string;
  token: string;
  enabled: boolean;
}

/** Config lue à chaque appel : null = non configuré (aucun secret en base). */
export async function getPawapayConfig(): Promise<PawapayConfig | null> {
  const settings = await getSettings();
  const enabled = settings["pawapay_enabled"] === true;
  const baseUrl = (process.env.PAWAPAY_API_BASE ?? "").replace(/\/+$/, "");
  const token = process.env.PAWAPAY_API_TOKEN ?? "";
  if (!enabled || !baseUrl || !token) return null;
  return { baseUrl, token, enabled };
}

export function isPawapayConfiguredEnv(): boolean {
  return Boolean(process.env.PAWAPAY_API_BASE && process.env.PAWAPAY_API_TOKEN);
}

/* ------------------------------------------------------------------ */
/* Helpers purs (testables sans réseau)                                */
/* ------------------------------------------------------------------ */

/** Corps de la requête d'initiation (v2). */
export function buildDepositBody(params: {
  depositId: string;
  amount: string;
  currency: string;
  phoneNumber: string;
  provider?: string | null;
  customerMessage: string;
  orderId: string;
}): Record<string, unknown> {
  const accountDetails: Record<string, string> = {
    phoneNumber: params.phoneNumber,
  };
  if (params.provider) accountDetails.provider = params.provider;
  return {
    depositId: params.depositId,
    amount: params.amount,
    currency: params.currency,
    payer: { type: "MMO", accountDetails },
    customerMessage: params.customerMessage.slice(0, 22),
    metadata: [{ orderId: params.orderId }],
  };
}

/**
 * Décide du sort d'un statut distant sur un dépôt existant.
 * Retour : nouvelle statut local, ou null si inchangé / no-op.
 */
export function decideDepositStatus(
  current: PawapayDepositRow["status"],
  remote: string | null,
): PawapayDepositRow["status"] | null {
  if (FINAL_STATUSES.has(current)) return null; // déjà final : idempotent
  if (!remote) return null;
  switch (remote) {
    case "ACCEPTED":
      return current === "INITIATED" ? "ACCEPTED" : null;
    case "SUBMITTED":
    case "PROCESSING":
      return "SUBMITTED";
    case "COMPLETED":
      return "COMPLETED";
    case "FAILED":
      return "FAILED";
    case "NOT_FOUND":
      return "NOT_FOUND";
    default:
      return null;
  }
}

/** Contrôle montant/devise d'un COMPLETED contre la commande. */
export function evaluateCompletion(
  order: { total_fiat_amount: string; fiat_currency: string },
  remote: { amount?: string; currency?: string },
): { ok: boolean; reason?: string } {
  if (!remote.amount) return { ok: false, reason: "amount_missing" };
  if ((remote.currency ?? "").toUpperCase() !== order.fiat_currency) {
    return { ok: false, reason: "currency_mismatch" };
  }
  if (cmpDec(parseDec(String(remote.amount)), parseDec(order.total_fiat_amount)) !== 0) {
    return { ok: false, reason: "amount_mismatch" };
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* Appels provider                                                     */
/* ------------------------------------------------------------------ */

async function providerFetch<T>(
  config: PawapayConfig,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${config.baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store",
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    const msg =
      (body as { failureReason?: { failureMessage?: string } } | null)?.failureReason
        ?.failureMessage ?? `PawaPay ${res.status}`;
    throw badRequest(msg);
  }
  return body as T;
}

/* ------------------------------------------------------------------ */
/* Initiation (client → PUSH sur le téléphone)                         */
/* ------------------------------------------------------------------ */

export async function initiatePawapayDeposit(params: {
  actor: Actor;
  reference: string;
  phoneNumber: string;
  provider?: string | null;
}): Promise<{ depositId: string; status: string }> {
  const { actor } = params;
  const order = await getOrderOrFail(params.reference);
  if (order.user_id !== actor.id) throw forbidden();
  if (order.side !== "BUY") throw badRequest("PawaPay s'applique aux commandes d'achat");
  if (order.status !== "PAYMENT_PENDING") {
    throw conflict(
      "INVALID_STATE",
      `Paiement impossible pour une commande au statut ${order.status}`,
    );
  }

  const config = await getPawapayConfig();
  if (!config) {
    throw badRequest("PawaPay n'est pas configuré sur cette plateforme — utilisez le dépôt manuel");
  }

  const phoneNumber = params.phoneNumber.replace(/[^\d+]/g, "");
  if (phoneNumber.replace(/\D/g, "").length < 6 || phoneNumber.length > 20) {
    throw badRequest("Numéro Mobile Money invalide");
  }

  const supabase = createAdminClient();

  // Une seule tentative non-finalle par commande
  const { data: active } = await supabase
    .from("pawapay_deposits")
    .select("id, status")
    .eq("order_id", order.id)
    .not("status", "in", "(COMPLETED,FAILED,REJECTED,NOT_FOUND)")
    .order("created_at", { ascending: false })
    .limit(1);
  if (active && active.length > 0) {
    throw conflict("DEPOSIT_PENDING", "Un paiement PawaPay est déjà en cours pour cette commande");
  }

  const depositId = randomUUID();
  const { error: insErr } = await supabase.from("pawapay_deposits").insert({
    order_id: order.id,
    deposit_id: depositId,
    amount: order.total_fiat_amount,
    currency: order.fiat_currency,
    phone_number: phoneNumber,
    provider: params.provider ?? null,
    status: "INITIATED",
    requested_at: new Date().toISOString(),
  });
  if (insErr) throw fromPostgresError(insErr) ?? badRequest("Dépôt PawaPay non enregistré");

  const body = buildDepositBody({
    depositId,
    amount: order.total_fiat_amount,
    currency: order.fiat_currency,
    phoneNumber,
    provider: params.provider ?? null,
    customerMessage: order.reference,
    orderId: order.id,
  });

  let initiation: { status?: string; failureReason?: unknown };
  try {
    initiation = await providerFetch<typeof initiation>(config, "/v2/deposits", {
      method: "POST",
      body: JSON.stringify(body),
    });
  } catch (e) {
    // Réseau : la ligne reste INITIATED (réconciliation possible via re-check)
    await logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "pawapay.initiation_error",
      entityType: "exchange_orders",
      entityId: order.id,
      data: { reference: order.reference, depositId, error: String(e) },
    });
    throw badRequest("PawaPay injoignable — réessayez dans un instant");
  }

  const status =
    initiation.status === "ACCEPTED" || initiation.status === "DUPLICATE_IGNORED"
      ? "ACCEPTED"
      : initiation.status === "REJECTED"
        ? "REJECTED"
        : "INITIATED";

  const { error: updErr } = await supabase
    .from("pawapay_deposits")
    .update({
      status,
      failure_reason:
        status === "REJECTED" ? (initiation.failureReason ?? { raw: initiation }) : null,
      last_payload: initiation as Record<string, unknown>,
    })
    .eq("deposit_id", depositId);
  if (updErr) throw fromPostgresError(updErr) ?? badRequest("Mise à jour impossible");

  await logAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: "pawapay.initiated",
    entityType: "exchange_orders",
    entityId: order.id,
    data: { reference: order.reference, depositId, status, phone: phoneNumber },
  });

  if (status === "REJECTED") {
    return { depositId, status };
  }
  return { depositId, status };
}

/* ------------------------------------------------------------------ */
/* Statut (polling client avec re-check optionnel)                     */
/* ------------------------------------------------------------------ */

export async function getPawapayStatus(params: {
  actor: Actor;
  reference: string;
  refresh?: boolean;
}): Promise<Record<string, unknown> | null> {
  const order = await getOrderOrFail(params.reference);
  if (order.user_id !== params.actor.id) throw forbidden();

  const supabase = createAdminClient();
  const { data } = await supabase
    .from("pawapay_deposits")
    .select("*")
    .eq("order_id", order.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  const row = data as PawapayDepositRow;

  if (params.refresh && !FINAL_STATUSES.has(row.status)) {
    await refreshDeposit(row);
    const { data: fresh } = await supabase
      .from("pawapay_deposits")
      .select("*")
      .eq("id", row.id)
      .maybeSingle();
    return serialize(fresh as PawapayDepositRow);
  }
  return serialize(row);
}

/** Re-check serveur : la vérité vient de l'API PawaPay. */
async function refreshDeposit(row: PawapayDepositRow): Promise<void> {
  const config = await getPawapayConfig();
  if (!config || FINAL_STATUSES.has(row.status)) return;
  try {
    const res = await providerFetch<{
      status?: string;
      data?: Record<string, unknown>;
    }>(config, `/v2/deposits/${row.deposit_id}`);
    const remoteStatus = res.status === "FOUND" ? String(res.data?.status ?? "") : "NOT_FOUND";
    await applyRemote(row, remoteStatus, res.data ?? null);
  } catch {
    /* injoignable : on garde l'état connu, le callback ou le prochain refresh rattrapera */
  }
}

async function applyRemote(
  row: PawapayDepositRow,
  remoteStatus: string,
  remoteData: Record<string, unknown> | null,
): Promise<void> {
  const next = decideDepositStatus(row.status, remoteStatus);
  if (!next && remoteStatus !== "COMPLETED") return;

  const supabase = createAdminClient();

  if (next === "COMPLETED") {
    const order = (await getOrderOrFailById(row.order_id)) as ExchangeOrderRow;
    const check = evaluateCompletion(order, {
      amount: remoteData ? String(remoteData.amount ?? row.amount) : row.amount,
      currency: remoteData ? String(remoteData.currency ?? row.currency) : row.currency,
    });
    if (!check.ok) {
      await supabase
        .from("pawapay_deposits")
        .update({
          status: "FAILED",
          failure_reason: { code: check.reason },
          last_payload: (remoteData ?? {}) as Record<string, unknown>,
        })
        .eq("id", row.id);
      await logAudit({
        actorId: order.user_id,
        actorRole: "SYSTEM",
        action: "pawapay.amount_mismatch",
        entityType: "exchange_orders",
        entityId: order.id,
        data: { depositId: row.deposit_id, reason: check.reason },
      });
      return;
    }
    await finalizeCompleted(row, order, remoteData);
    return;
  }

  if (next) {
    await supabase
      .from("pawapay_deposits")
      .update({
        status: next,
        failure_reason:
          next === "FAILED" || next === "NOT_FOUND"
            ? ((remoteData as { failureReason?: unknown } | null)?.failureReason ??
               { status: remoteStatus })
            : undefined,
        last_payload: (remoteData ?? { status: remoteStatus }) as Record<string, unknown>,
      })
      .eq("id", row.id);
  }
}

/**
 * COMPLETED conforme → PAYMENT_PENDING → PAYMENT_SUBMITTED + audit + notif.
 * Jamais PAYMENT_RECEIVED : la validation financière admin reste requise.
 */
async function finalizeCompleted(
  row: PawapayDepositRow,
  order: ExchangeOrderRow,
  remoteData: Record<string, unknown> | null,
): Promise<void> {
  const supabase = createAdminClient();
  const providerTxId =
    (remoteData && String(remoteData.providerTransactionId ?? "")) ||
    row.provider_transaction_id ||
    row.deposit_id;

  const { error } = await supabase
    .from("pawapay_deposits")
    .update({
      status: "COMPLETED",
      provider_transaction_id: providerTxId,
      completed_at: new Date().toISOString(),
      last_payload: (remoteData ?? {}) as Record<string, unknown>,
    })
    .eq("id", row.id);
  if (error) throw fromPostgresError(error) ?? badRequest("Mise à jour du dépôt impossible");

  if (order.status === "PAYMENT_PENDING") {
    await transitionOrder({
      order,
      to: "PAYMENT_SUBMITTED",
      actor: { id: order.user_id, role: "SYSTEM" },
      comment: `Paiement PawaPay confirmé — réf ${providerTxId}`,
    });
    await notifyUser({
      userId: order.user_id,
      type: "payment.submitted",
      title: "Paiement PawaPay reçu",
      body: `Votre paiement pour la commande ${order.reference} est confirmé — vérification par notre équipe.`,
      data: { reference: order.reference, provider_txid: providerTxId },
      withEmail: true,
    });
  }

  await logAudit({
    actorId: order.user_id,
    actorRole: "SYSTEM",
    action: "pawapay.completed",
    entityType: "exchange_orders",
    entityId: order.id,
    data: { reference: order.reference, depositId: row.deposit_id, providerTxId },
  });
}

async function getOrderOrFailById(orderId: string): Promise<ExchangeOrderRow> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("exchange_orders")
    .select("*")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw fromPostgresError(error) ?? badRequest("Commande introuvable");
  if (!data) throw notFound("Commande introuvable");
  return data as ExchangeOrderRow;
}

/* ------------------------------------------------------------------ */
/* Webhook : déclencheur, le re-check fait foi                         */
/* ------------------------------------------------------------------ */

export async function handlePawapayCallback(payload: unknown): Promise<{
  received: boolean;
  applied: string;
}> {
  const p = payload as { depositId?: string; status?: string } | null;
  if (!p?.depositId) throw badRequest("Callback sans depositId");

  const supabase = createAdminClient();
  const { data } = await supabase
    .from("pawapay_deposits")
    .select("*")
    .eq("deposit_id", p.depositId)
    .maybeSingle();
  // Dépôt inconnu : on répond200 (idempotent) pour stopper les retries
  if (!data) return { received: true, applied: "ignored_unknown_deposit" };
  const row = data as PawapayDepositRow;
  if (FINAL_STATUSES.has(row.status)) return { received: true, applied: "ignored_already_final" };

  //1) Re-check serveur (source de vérité)
  const config = await getPawapayConfig();
  if (config) {
    try {
      const res = await providerFetch<{ status?: string; data?: Record<string, unknown> }>(
        config,
        `/v2/deposits/${row.deposit_id}`,
      );
      const remoteStatus = res.status === "FOUND" ? String(res.data?.status ?? "") : "NOT_FOUND";
      await applyRemote(row, remoteStatus, res.data ?? null);
      return { received: true, applied: "rechecked" };
    } catch {
      /* API injoignable : on retombe sur le payload du callback */
    }
  }

  //2) Repli : payload callback — uniquement pour UN dépôt que nous avons
  //   créé, au montant/devise enregistrés (jamais de création ex nihilo).
  await applyRemote(row, String(p.status ?? ""), p as Record<string, unknown>);
  return { received: true, applied: "callback_payload" };
}

function serialize(row: PawapayDepositRow): Record<string, unknown> {
  return {
    depositId: row.deposit_id,
    status: row.status,
    amount: row.amount,
    currency: row.currency,
    phoneNumber: row.phone_number,
    provider: row.provider,
    providerTransactionId: row.provider_transaction_id,
    failureReason: row.failure_reason,
    requestedAt: row.requested_at,
    completedAt: row.completed_at,
  };
}
