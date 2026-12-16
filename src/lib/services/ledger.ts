import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, fromPostgresError } from "@/lib/services/errors";
import type { Actor, ExchangeOrderRow } from "@/lib/types/db";

/**
 * Journal comptable en partie double.
 * Chaque écriture est auto-équilibrée (contrainte déclenchée en base).
 *
 * Achat de crypto (BUY) :
 *   1) À la réception du paiement :
 *        Dr 1010 Cash Mobile Money        total reçu
 *        Cr 4010 Revenus frais            frais
 *        Cr 2010 Dettes clients           total − frais
 *        (Cr 2015 Surpaiements            excess éventuel)
 *   2) À l'envoi de la crypto :
 *        Dr 2010 Dettes clients           total − frais
 *        Cr 1100 Stock cryptomonnaies     total − frais
 */

async function getAccount(supabase: ReturnType<typeof createAdminClient>, code: string): Promise<string> {
  const { data, error } = await supabase.from("ledger_accounts").select("id").eq("code", code).maybeSingle();
  if (error || !data) throw badRequest(`Compte comptable introuvable : ${code}`);
  return data.id;
}

interface Entry {
  accountId: string;
  direction: "DEBIT" | "CREDIT";
  amount: string;
  currency: string;
  memo?: string;
}

async function postTransaction(params: {
  type: string;
  description: string;
  orderId?: string | null;
  reference?: string | null;
  entries: Entry[];
  actor?: Actor | null;
}): Promise<string> {
  const supabase = createAdminClient();
  const { data: tx, error } = await supabase
    .from("ledger_transactions")
    .insert({
      order_id: params.orderId ?? null,
      type: params.type,
      description: params.description,
      reference: params.reference ?? null,
      created_by: params.actor?.adminId ?? params.actor?.id ?? null,
    })
    .select("id")
    .single();
  if (error) throw fromPostgresError(error) ?? badRequest("Création de l'écriture comptable impossible");

  const rows = params.entries
    .filter((e) => Number(e.amount) > 0)
    .map((e) => ({
      transaction_id: tx.id,
      account_id: e.accountId,
      direction: e.direction,
      amount: e.amount,
      currency: e.currency,
      memo: e.memo ?? null,
    }));
  if (rows.length < 2) throw badRequest("Écriture comptable incomplète");

  const { error: errEntries } = await supabase.from("ledger_entries").insert(rows);
  if (errEntries) throw fromPostgresError(errEntries) ?? badRequest("Écriture comptable refusée");
  return tx.id as string;
}

/** Écriture 1 — réception du paiement fiat (validation financière). */
export async function recordOrderSale(
  order: ExchangeOrderRow,
  amountReceived: string,
  actor: Actor | null,
): Promise<string> {
  const supabase = createAdminClient();
  const [cash, fees, payable, overpay] = await Promise.all([
    getAccount(supabase, "1010_MOMO_CASH"),
    getAccount(supabase, "4010_EXCHANGE_FEES"),
    getAccount(supabase, "2010_CUSTOMER_PAYABLE"),
    getAccount(supabase, "2015_CUSTOMER_OVERPAYMENTS"),
  ]);

  const total = Number(order.total_fiat_amount);
  const fee = Number(order.fee_amount);
  const received = Number(amountReceived);
  if (!Number.isFinite(received) || received <= 0) throw badRequest("Montant reçu invalide");
  const payableAmount = total - fee;
  const excess = received - total;
  if (excess < 0) {
    throw badRequest("Montant reçu inférieur au montant attendu — utiliser la décision AMOUNT_MISMATCH");
  }

  const entries: Entry[] = [
    { accountId: cash, direction: "DEBIT", amount: fmt(received), currency: order.fiat_currency, memo: "Paiement Mobile Money reçu" },
  ];
  if (fee > 0) entries.push({ accountId: fees, direction: "CREDIT", amount: fmt(fee), currency: order.fiat_currency, memo: "Frais de service" });
  if (payableAmount > 0) entries.push({ accountId: payable, direction: "CREDIT", amount: fmt(payableAmount), currency: order.fiat_currency, memo: "Crypto due au client" });
  if (excess > 0.004) entries.push({ accountId: overpay, direction: "CREDIT", amount: fmt(excess), currency: order.fiat_currency, memo: "Surpaiement à régulariser" });

  return postTransaction({
    type: "ORDER_SALE",
    description: `Vente crypto — commande ${order.reference}`,
    orderId: order.id,
    reference: order.reference,
    entries,
    actor,
  });
}

/** Écriture 2 — sortie de crypto (transfert diffusé). */
export async function recordCryptoSent(
  order: ExchangeOrderRow,
  quantity: string,
  actor: Actor | null,
): Promise<string> {
  const supabase = createAdminClient();
  const [payable, inventory] = await Promise.all([
    getAccount(supabase, "2010_CUSTOMER_PAYABLE"),
    getAccount(supabase, "1100_CRYPTO_INVENTORY"),
  ]);

  const total = Number(order.total_fiat_amount);
  const fee = Number(order.fee_amount);
  const settle = total - fee;
  if (settle <= 0) throw badRequest("Montant de règlement invalide");

  return postTransaction({
    type: "CRYPTO_SENT",
    description: `Sortie crypto ${quantity} — commande ${order.reference}`,
    orderId: order.id,
    reference: order.reference,
    entries: [
      { accountId: payable, direction: "DEBIT", amount: fmt(settle), currency: order.fiat_currency, memo: "Règlement de la dette client" },
      { accountId: inventory, direction: "CREDIT", amount: fmt(settle), currency: order.fiat_currency, memo: "Sortie de stock crypto" },
    ],
    actor,
  });
}

/**
 * Écriture SELL 1 — réception du dépôt crypto (validation financière VENTE) :
 *   Dr 1100 Stock cryptomonnaies     brut (= total + frais)
 *   Cr 4010 Revenus frais             frais
 *   Cr 2010 Dettes clients            total (dette fiat envers le client)
 */
export async function recordCryptoReceivedSell(
  order: ExchangeOrderRow,
  actor: Actor | null,
): Promise<string> {
  const supabase = createAdminClient();
  const [inventory, fees, payable] = await Promise.all([
    getAccount(supabase, "1100_CRYPTO_INVENTORY"),
    getAccount(supabase, "4010_EXCHANGE_FEES"),
    getAccount(supabase, "2010_CUSTOMER_PAYABLE"),
  ]);

  const payout = Number(order.total_fiat_amount); // brut − frais (dû au client)
  const fee = Number(order.fee_amount);
  if (!Number.isFinite(payout) || payout <= 0) throw badRequest("Montant de vente invalide");
  const gross = payout + fee;

  const entries: Entry[] = [
    { accountId: inventory, direction: "DEBIT", amount: fmt(gross), currency: order.fiat_currency, memo: "Réception du dépôt crypto client" },
  ];
  if (fee > 0) entries.push({ accountId: fees, direction: "CREDIT", amount: fmt(fee), currency: order.fiat_currency, memo: "Frais de service (vente)" });
  entries.push({ accountId: payable, direction: "CREDIT", amount: fmt(payout), currency: order.fiat_currency, memo: "Fiats dus au client (vente)" });

  return postTransaction({
    type: "CRYPTO_RECEIVED_SELL",
    description: `Réception dépôt crypto — commande ${order.reference}`,
    orderId: order.id,
    reference: order.reference,
    entries,
    actor,
  });
}

/**
 * Écriture SELL 2 — crédit Mobile Money effectué :
 *   Dr 2010 Dettes clients            total
 *   Cr 1010 Cash Mobile Money         total
 */
export async function recordMoMoPayout(
  order: ExchangeOrderRow,
  actor: Actor | null,
): Promise<string> {
  const supabase = createAdminClient();
  const [payable, cash] = await Promise.all([
    getAccount(supabase, "2010_CUSTOMER_PAYABLE"),
    getAccount(supabase, "1010_MOMO_CASH"),
  ]);

  const payout = Number(order.total_fiat_amount);
  if (!Number.isFinite(payout) || payout <= 0) throw badRequest("Montant de crédit invalide");

  return postTransaction({
    type: "MOMO_PAYOUT_SELL",
    description: `Crédit Mobile Money — commande ${order.reference}`,
    orderId: order.id,
    reference: order.reference,
    entries: [
      { accountId: payable, direction: "DEBIT", amount: fmt(payout), currency: order.fiat_currency, memo: "Règlement de la dette client" },
      { accountId: cash, direction: "CREDIT", amount: fmt(payout), currency: order.fiat_currency, memo: "Sortie de cash Mobile Money" },
    ],
    actor,
  });
}

function fmt(n: number): string {
  return n.toFixed(2);
}
