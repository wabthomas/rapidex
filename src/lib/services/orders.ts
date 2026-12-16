import { createAdminClient } from "@/lib/supabase/admin";
import {
  badRequest,
  conflict,
  forbidden,
  fromPostgresError,
  notFound,
} from "@/lib/services/errors";
import { validateWalletAddress } from "@/lib/domain/wallet";
import { assertCryptoBounds, assertFiatBounds } from "@/lib/domain/money";
import { getQuote, getSettings } from "@/lib/services/pricing";
import { notifyUser } from "@/lib/services/notifications";
import { logAudit } from "@/lib/services/audit";
import type {
  Actor,
  ExchangeOrderRow,
  PaymentAccountRow,
} from "@/lib/types/db";
import type { OrderStatus } from "@/lib/domain/status";

/** Adresse de dépôt active de la plateforme pour un réseau (flux VENTE). */
export async function getActiveDepositAddress(networkId: string): Promise<string | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("deposit_addresses")
    .select("address")
    .eq("network_id", networkId)
    .eq("is_active", true)
    .maybeSingle();
  if (error) throw badRequest("Lecture de l'adresse de dépôt impossible");
  return data?.address ?? null;
}

/**
 * Création d'une commande en brouillon (snapshot du taux et des frais).
 *  - BUY : le client fournit son adresse de réception ; la confirmation
 *    (DRAFT → PAYMENT_PENDING) affecte un compte Mobile Money bénéficiaire.
 *  - SELL : l'adresse de dépôt de la plateforme (réseau) est affectée côté
 *    serveur ; le client fournit son numéro Mobile Money à créditer.
 */
export async function createDraftOrder(params: {
  actor: Actor;
  side: "BUY" | "SELL";
  cryptoSymbol: string;
  networkCode: string;
  cryptoAmount: string;
  walletAddress?: string;
  payoutMomoNumber?: string;
  payoutMomoOperator?: string;
  ip?: string | null;
}): Promise<{ order: ExchangeOrderRow }> {
  const { actor, side } = params;
  const supabase = createAdminClient();

  const quote = await getQuote({
    cryptoSymbol: params.cryptoSymbol,
    networkCode: params.networkCode,
    cryptoAmount: params.cryptoAmount,
    side,
  });

  let walletAddress: string;
  if (side === "SELL") {
    const numero = params.payoutMomoNumber?.trim() ?? "";
    const operateur = params.payoutMomoOperator?.trim() ?? "";
    if (numero.length < 6 || numero.length > 30) {
      throw badRequest("Numéro Mobile Money à créditer invalide (6 à 30 caractères)");
    }
    if (operateur.length < 2 || operateur.length > 30) {
      throw badRequest("Opérateur Mobile Money requis pour une vente");
    }
    const deposit = await getActiveDepositAddress(quote.network.id);
    if (!deposit) {
      throw badRequest(
        `Aucune adresse de dépôt configurée pour le réseau ${quote.network.code} — contactez le support`,
      );
    }
    const w = validateWalletAddress(quote.network.code, deposit);
    if (!w.valid) {
      throw badRequest(`Adresse de dépôt plateforme invalide : ${w.reason}`, { code: w.code });
    }
    walletAddress = w.normalized;
  } else {
    if (!params.walletAddress) throw badRequest("Adresse de portefeuille requise");
    const w = validateWalletAddress(quote.network.code, params.walletAddress);
    if (!w.valid) {
      throw badRequest(`Adresse de portefeuille invalide : ${w.reason}`, { code: w.code });
    }
    walletAddress = w.normalized;
  }

  const fiatForBounds = side === "SELL" ? (quote.payoutFiat ?? "0") : quote.totalFiat;
  try {
    assertCryptoBounds(params.cryptoAmount, quote.minCrypto, quote.maxCrypto);
    assertFiatBounds(fiatForBounds, quote.minOrderFiat, quote.maxOrderFiat);
  } catch (e) {
    throw badRequest(e instanceof Error ? e.message : "Montant hors bornes");
  }

  const settings = await getSettings();
  const kycThreshold = Number(settings["kyc_required_above_fiat"] ?? Infinity);
  const kycAmount = side === "SELL" ? Number(quote.grossFiat) : Number(quote.totalFiat);
  if (kycAmount >= kycThreshold) {
    const { data: u } = await supabase.from("users").select("kyc_status").eq("id", actor.id).maybeSingle();
    if (!u || u.kyc_status !== "APPROVED") {
      throw forbidden("Vérification d'identité (KYC) requise pour ce montant");
    }
  }

  const { data, error } = await supabase
    .from("exchange_orders")
    .insert({
      user_id: actor.id,
      side,
      crypto_id: quote.crypto.id,
      network_id: quote.network.id,
      crypto_amount: quote.cryptoAmount,
      crypto_received: quote.cryptoReceived,
      wallet_address: walletAddress,
      wallet_address_confirmed: false,
      fiat_currency: quote.fiatCurrency,
      rate: quote.rate,
      rate_id: quote.rateId,
      fee_amount: quote.feeFiat,
      // BUY : ce que le client paie (brut + frais) · SELL : ce qu'il reçoit (brut − frais)
      total_fiat_amount: side === "SELL" ? quote.payoutFiat! : quote.totalFiat,
      status: "DRAFT",
      ...(side === "SELL"
        ? {
            payout_momo_number: params.payoutMomoNumber!.trim(),
            payout_momo_operator: params.payoutMomoOperator!.trim(),
            rate_expires_at: quote.rateExpiresAt ?? null,
          }
        : {}),
      created_ip: params.ip ?? null,
      metadata: {
        fee_percentage: quote.feePercentage,
        crypto_symbol: quote.crypto.symbol,
        network_code: quote.network.code,
        quote_generated_at: new Date().toISOString(),
        demo: settings["demo_mode"] === true,
      },
    })
    .select("*")
    .single();

  if (error) throw fromPostgresError(error) ?? badRequest("Création de commande impossible");

  await logAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: "order.created",
    entityType: "exchange_orders",
    entityId: data.id,
    data: { reference: data.reference, total: data.total_fiat_amount },
  });

  await notifyUser({
    userId: actor.id,
    type: "order.created",
    title: side === "SELL" ? "Vente créée" : "Commande créée",
    body:
      side === "SELL"
        ? `Votre vente ${data.reference} a été créée. Confirmez-la pour recevoir l'adresse de dépôt.`
        : `Votre commande ${data.reference} a été créée. Confirmez-la pour recevoir vos instructions de paiement.`,
    data: { reference: data.reference },
    withEmail: true,
  });

  return { order: data as ExchangeOrderRow };
}

/** Affecte le compte Mobile Money bénéficiaire selon pays/devise du client. */
async function pickPaymentAccount(order: ExchangeOrderRow): Promise<PaymentAccountRow | null> {
  const supabase = createAdminClient();
  const { data: user } = await supabase
    .from("users")
    .select("country")
    .eq("id", order.user_id)
    .maybeSingle();

  const country = user?.country ?? "RW";
  // 1) compte actif correspondant pays + devise
  let q = supabase
    .from("payment_accounts")
    .select("*")
    .eq("is_active", true)
    .eq("currency", order.fiat_currency)
    .order("created_at");
  const { data: sameCountry } = await q.eq("country", country).limit(1).maybeSingle();
  if (sameCountry) return sameCountry as PaymentAccountRow;

  // 2) sinon, premier compte actif de la devise
  const { data: anyAccount } = await supabase
    .from("payment_accounts")
    .select("*")
    .eq("is_active", true)
    .eq("currency", order.fiat_currency)
    .order("created_at")
    .limit(1)
    .maybeSingle();
  return (anyAccount as PaymentAccountRow | null) ?? null;
}

/**
 * Confirmation du récapitulatif → instructions de paiement.
 * DRAFT → PAYMENT_PENDING (délai calculé par le trigger), adresse confirmée.
 */
export async function confirmOrder(params: {
  actor: Actor;
  reference: string;
  walletAddressConfirmed: boolean;
}): Promise<{ order: ExchangeOrderRow }> {
  if (!params.walletAddressConfirmed) {
    throw badRequest("Vous devez confirmer l'adresse du portefeuille destinataire");
  }
  const supabase = createAdminClient();
  const order = await getOrderOrFail(params.reference);
  if (order.user_id !== params.actor.id) throw forbidden();
  if (order.status !== "DRAFT") throw conflict("INVALID_STATE", "Cette commande n'est plus modifiable");

  const account = order.side === "SELL" ? null : await pickPaymentAccount(order);

  const { data, error } = await supabase.rpc("app_set_order_status", {
    p_order_id: order.id,
    p_to: "PAYMENT_PENDING",
    p_actor_id: params.actor.id,
    p_actor_role: params.actor.role,
    p_comment: null,
  });
  if (error) throw fromPostgresError(error) ?? badRequest("Confirmation impossible");

  // Enregistre la confirmation d'adresse + le compte bénéficiaire
  const { error: errUpd } = await supabase
    .from("exchange_orders")
    .update({
      wallet_address_confirmed: true,
      payment_account_id: account?.id ?? null,
    })
    .eq("id", order.id)
    .eq("status", "PAYMENT_PENDING");
  if (errUpd) throw fromPostgresError(errUpd) ?? badRequest("Mise à jour impossible");

  const updated = await getOrderOrFail(params.reference);

  await logAudit({
    actorId: params.actor.id,
    actorRole: params.actor.role,
    action: "order.confirmed",
    entityType: "exchange_orders",
    entityId: order.id,
    data: { reference: order.reference, payment_account: account?.label ?? null },
  });

  if (updated.side === "SELL") {
    await notifyUser({
      userId: order.user_id,
      type: "payment.instructions_available",
      title: "Instructions de dépôt disponibles",
      body: `Envoyez exactement ${updated.crypto_amount} ${String(updated.metadata?.crypto_symbol ?? "")} à l'adresse de dépôt pour la vente ${updated.reference}.`,
      data: { reference: updated.reference, crypto_amount: updated.crypto_amount },
      withEmail: true,
    });
  } else {
    await notifyUser({
      userId: order.user_id,
      type: "payment.instructions_available",
      title: "Instructions de paiement disponibles",
      body: `Payez exactement ${updated.total_fiat_amount} ${updated.fiat_currency} pour la commande ${updated.reference} avant l'échéance.`,
      data: { reference: updated.reference, total: updated.total_fiat_amount },
      withEmail: true,
    });
  }

  return { order: updated };
}

/** Charge une commande par référence (ou lance 404). */
export async function getOrderOrFail(reference: string): Promise<ExchangeOrderRow> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("exchange_orders")
    .select("*")
    .eq("reference", reference.toUpperCase())
    .maybeSingle();
  if (error) throw fromPostgresError(error) ?? notFound("Commande introuvable");
  if (!data) throw notFound(`Commande ${reference} introuvable`);
  return data as ExchangeOrderRow;
}

/**
 * Transition de statut atomique (fonction SQL) : la base valide la
 * transition, exige le commentaire si requis et historise automatiquement.
 */
export async function transitionOrder(params: {
  order: ExchangeOrderRow;
  to: OrderStatus;
  actor: Actor;
  comment?: string | null;
}): Promise<ExchangeOrderRow> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.rpc("app_set_order_status", {
    p_order_id: params.order.id,
    p_to: params.to,
    p_actor_id: params.actor.id,
    p_actor_role: params.actor.role,
    p_comment: params.comment ?? null,
  });
  if (error) throw fromPostgresError(error) ?? badRequest("Transition impossible");
  const rows = (data ?? []) as ExchangeOrderRow[];
  if (rows.length === 0) {
    // déjà dans le statut cible — no-op
    if (params.order.status === params.to) return params.order;
    throw conflict("INVALID_TRANSITION", `Transition impossible : ${params.order.status} → ${params.to}`);
  }
  return rows[0];
}

export interface OrderListParams {
  userId?: string;
  status?: OrderStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}

export async function listOrders(params: OrderListParams): Promise<{
  rows: (ExchangeOrderRow & {
    crypto_symbol: string;
    network_code: string;
    user_email?: string;
    user_name?: string | null;
  })[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const supabase = createAdminClient();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 20));
  const from = (page - 1) * pageSize;

  let q = supabase
    .from("exchange_orders")
    .select(
      "*, cryptocurrencies!inner(symbol), blockchain_networks!inner(code), users!inner(email, full_name)",
      { count: "exact" },
    );
  if (params.userId) q = q.eq("user_id", params.userId);
  if (params.status) q = q.eq("status", params.status);
  if (params.search) {
    const s = params.search.trim();
    q = q.or(`reference.ilike.%${s}%,wallet_address.ilike.%${s}%,users.email.ilike.%${s}%`);
  }
  q = q.order("created_at", { ascending: false }).range(from, from + pageSize - 1);

  const { data, error, count } = await q;
  if (error) throw fromPostgresError(error) ?? badRequest("Liste des commandes impossible");

  const rows = (data ?? []).map((r) => {
    const row = r as unknown as ExchangeOrderRow & {
      cryptocurrencies: { symbol: string };
      blockchain_networks: { code: string };
      users: { email: string; full_name: string | null };
    };
    return {
      ...row,
      crypto_symbol: row.cryptocurrencies.symbol,
      network_code: row.blockchain_networks.code,
      user_email: row.users.email,
      user_name: row.users.full_name,
    };
  });

  return { rows, total: count ?? 0, page, pageSize };
}

/** Détail complet d'une commande pour l'écran de suivi. */
export async function getOrderDetail(reference: string, viewer: Actor) {
  const order = await getOrderOrFail(reference);
  if (viewer.role === "USER" && order.user_id !== viewer.id) throw forbidden();

  const supabase = createAdminClient();
  const [crypto, network, account, history, submissions, verifications, transfers, disputes, refunds, payouts] =
    await Promise.all([
      supabase.from("cryptocurrencies").select("*").eq("id", order.crypto_id).single(),
      supabase.from("blockchain_networks").select("*").eq("id", order.network_id).single(),
      order.payment_account_id
        ? supabase
            .from("payment_accounts")
            .select("*, payment_methods!inner(code, name)")
            .eq("id", order.payment_account_id)
            .single()
        : Promise.resolve({ data: null, error: null }),
      supabase
        .from("order_status_histories")
        .select("*")
        .eq("order_id", order.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("payment_submissions")
        .select("*, payment_proofs(*)")
        .eq("order_id", order.id)
        .order("submitted_at", { ascending: false }),
      supabase
        .from("payment_verifications")
        .select("*")
        .eq("order_id", order.id)
        .order("created_at", { ascending: true }),
      supabase
        .from("crypto_transfers")
        .select("*, blockchain_transactions(*)")
        .eq("order_id", order.id)
        .order("created_at", { ascending: false }),
      supabase.from("disputes").select("*").eq("order_id", order.id).order("created_at"),
      supabase.from("refunds").select("*").eq("order_id", order.id).order("created_at"),
      supabase
        .from("fiat_payouts")
        .select("*")
        .eq("order_id", order.id)
        .order("created_at", { ascending: false }),
    ]);

  const proofs = submissions.data?.flatMap((s) => s.payment_proofs ?? []) ?? [];
  // URL signée courte durée pour le justificatif le plus récent (propriétaire/admin)
  let proofUrl: string | null = null;
  const latestProof = proofs[0];
  if (latestProof) {
    const { data: signed } = await supabase.storage
      .from("payment-proofs")
      .createSignedUrl(latestProof.storage_path, 300);
    proofUrl = signed?.signedUrl ?? null;
  }

  return {
    order,
    crypto: crypto.data,
    network: network.data,
    paymentAccount: (account as { data: PaymentAccountRow & { payment_methods: { code: string; name: string } } | null }).data,
    history: history.data ?? [],
    submissions: submissions.data ?? [],
    proofs,
    proofUrl,
    verifications: verifications.data ?? [],
    transfers: transfers.data ?? [],
    disputes: disputes.data ?? [],
    refunds: refunds.data ?? [],
    payouts: payouts.data ?? [],
  };
}
