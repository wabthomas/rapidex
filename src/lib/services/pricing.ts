import { createAdminClient } from "@/lib/supabase/admin";
import { computeQuote, type Quote } from "@/lib/domain/money";
import { badRequest, notFound } from "@/lib/services/errors";
import type { CryptocurrencyRow, NetworkRow } from "@/lib/types/db";

/** Paramètres plateforme (platform_settings). */
export async function getSettings(): Promise<Record<string, unknown>> {
  const supabase = createAdminClient();
  const { data, error } = await supabase.from("platform_settings").select("key, value");
  if (error) throw badRequest("Lecture des paramètres impossible");
  const out: Record<string, unknown> = {};
  for (const row of data ?? []) out[row.key] = row.value;
  return out;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const all = await getSettings();
  return (key in all ? all[key] : fallback) as T;
}

/** Dernier taux actif pour une crypto/devise. */
export async function getActiveRate(
  cryptoId: string,
  currency: string,
): Promise<{ id: string; rate: string } | null> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("exchange_rates")
    .select("id, rate, effective_from")
    .eq("crypto_id", cryptoId)
    .eq("quote_currency", currency)
    .lte("effective_from", new Date().toISOString())
    .or("effective_to.is.null,effective_to.gt." + new Date().toISOString())
    .order("effective_from", { ascending: false })
    .limit(1);
  if (error) throw badRequest("Lecture du taux impossible");
  if (!data || data.length === 0) return null;
  return { id: data[0].id, rate: data[0].rate };
}

export interface FeeConfig {
  percentage: string;
  fixed: string;
  floor: string;
}

/** Frais actifs de la plateforme. */
export async function getActiveFees(): Promise<FeeConfig> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("fees")
    .select("code, fee_type, percentage, fixed_amount, is_active")
    .eq("is_active", true);
  if (error) throw badRequest("Lecture des frais impossible");
  let percentage = "0";
  let fixed = "0";
  let floor = "0";
  for (const f of data ?? []) {
    if (f.code === "PLATFORM_FEE") percentage = String(f.percentage);
    if (f.code === "MIN_FEE_FLOOR") floor = String(f.fixed_amount);
    if (f.fee_type === "FIXED" && f.code !== "MIN_FEE_FLOOR") fixed = String(f.fixed_amount);
  }
  return { percentage, fixed, floor };
}

export interface CatalogResult {
  cryptocurrencies: CryptocurrencyRow[];
  networks: (NetworkRow & { crypto_id: string; contract_address: string | null })[];
}

/** Catalogue pour le formulaire d'achat (crypto + réseaux compatibles). */
export async function getCatalog(): Promise<CatalogResult> {
  const supabase = createAdminClient();
  const [cryptoRes, netRes, linkRes] = await Promise.all([
    supabase.from("cryptocurrencies").select("*").eq("is_active", true).order("sort_order"),
    supabase.from("blockchain_networks").select("*").eq("is_active", true).order("name"),
    supabase.from("crypto_networks").select("crypto_id, network_id, contract_address, is_active").eq("is_active", true),
  ]);
  if (cryptoRes.error || netRes.error || linkRes.error) throw badRequest("Catalogue indisponible");

  const networkById = new Map((netRes.data ?? []).map((n) => [n.id, n]));
  const networks = (linkRes.data ?? [])
    .map((l) => {
      const n = networkById.get(l.network_id);
      if (!n) return null;
      return { ...n, crypto_id: l.crypto_id, contract_address: l.contract_address };
    })
    .filter((n): n is NonNullable<typeof n> => n !== null);

  return { cryptocurrencies: cryptoRes.data ?? [], networks };
}

export interface QuoteResult extends Quote {
  rateId: string;
  feePercentage: string;
  minOrderFiat: string;
  maxOrderFiat: string;
  minCrypto: string;
  maxCrypto: string | null;
}

/**
 * Calcul du récapitulatif : taux actif + frais + contrôles min/max.
 * Erreur 4xx si actif/réseau/taux indisponible ou bornes dépassées.
 */
export async function getQuote(params: {
  cryptoSymbol: string;
  networkCode: string;
  cryptoAmount: string;
}): Promise<QuoteResult & { crypto: CryptocurrencyRow; network: NetworkRow }> {
  const supabase = createAdminClient();
  const symbol = params.cryptoSymbol.toUpperCase();
  const netCode = params.networkCode.toUpperCase();

  const [cryptoRes, netRes, fees, settings] = await Promise.all([
    supabase.from("cryptocurrencies").select("*").eq("symbol", symbol).eq("is_active", true).maybeSingle(),
    supabase.from("blockchain_networks").select("*").eq("code", netCode).eq("is_active", true).maybeSingle(),
    getActiveFees(),
    getSettings(),
  ]);

  const crypto = cryptoRes.data;
  const network = netRes.data;
  if (!crypto) throw notFound(`Cryptomonnaie introuvable : ${symbol}`);
  if (!network) throw notFound(`Réseau introuvable : ${netCode}`);

  // Lien crypto↔réseau actif ?
  const link = await supabase
    .from("crypto_networks")
    .select("id")
    .eq("crypto_id", crypto.id)
    .eq("network_id", network.id)
    .eq("is_active", true)
    .maybeSingle();
  if (!link.data) throw badRequest(`${symbol} n'est pas disponible sur le réseau ${netCode}`);

  const currency = String(settings["default_currency"] ?? "RWF");
  const rateRow = await getActiveRate(crypto.id, currency);
  if (!rateRow) throw badRequest(`Aucun taux actif pour ${symbol}/${currency}`);

  const quote = computeQuote(
    {
      cryptoAmount: params.cryptoAmount,
      rate: rateRow.rate,
      feePercentage: fees.percentage,
      fixedFee: fees.fixed,
      minFeeFloor: fees.floor,
    },
    currency,
  );

  const minOrderFiat = String(settings["min_order_fiat"] ?? "0");
  const maxOrderFiat = String(settings["max_order_fiat"] ?? "1000000000");

  return {
    ...quote,
    rateId: rateRow.id,
    feePercentage: fees.percentage,
    minOrderFiat,
    maxOrderFiat,
    minCrypto: crypto.min_order_amount,
    maxCrypto: crypto.max_order_amount,
    crypto,
    network,
  };
}
