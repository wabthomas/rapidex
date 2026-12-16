import { createAdminClient } from "@/lib/supabase/admin";
import {
  cmpDec,
  decToNumber,
  formatDec,
  mulDec,
  parseDec,
  roundDec,
  subDec,
} from "@/lib/domain/money";

/**
 * Synchronisation temps réel des marchés — voir docs/architecture.md §13.
 *
 * - Prix crypto → USDT : Binance REST public (cléless).
 * - USD → RWF          : open.er-api.com (cléless).
 * - `rate_RWF = prix_USDT × USD_RWF` en décimal exact (`mulDec`).
 * - Jamais de taux inventé : si un provider échoue, on n'écrit rien et les
 *   derniers taux connus restent en place.
 * - Insertion anti-bruit : `|Δ| ≥ 0,05 %` ou âge ≥ 5 min (historique 24 h).
 */

const TICKER_URL = "https://api.binance.com/api/v3/ticker/24hr";
const FX_URL = "https://open.er-api.com/v6/latest/USD";
const TIMEOUT_MS = 8000;

/** Paires Binance par symbole crypto (USDT = taux RWF direct). */
export const BINANCE_PAIRS: Record<string, string> = {
  BTC: "BTCUSDT",
  ETH: "ETHUSDT",
  USDC: "USDCUSDT",
  SOL: "SOLUSDT",
  TRX: "TRXUSDT",
};

const MIN_CHANGE_PCT = 0.05;
const MIN_AGE_MS = 5 * 60 * 1000;
const SCHEDULER_INTERVAL_MS = 2 * 60 * 1000;
const SCHEDULER_KEY = Symbol.for("mgx.marketSyncScheduler");

/* ------------------------------------------------------------------ */
/* Fonctions pures (testables sans réseau ni base)                     */
/* ------------------------------------------------------------------ */

/**
 * Calcule les taux RWF à partir des prix USDT et du taux USD→RWF.
 * - `USDT` (stable) = taux FX directement.
 * - Symbole sans ticker (provider incomplet) → ignoré (jamais fabriqué).
 */
export function computeRwfRates(
  symbols: string[],
  tickers: Record<string, string>,
  usdtRwf: string,
): { symbol: string; rate: string }[] {
  const fx = parseDec(usdtRwf);
  const out: { symbol: string; rate: string }[] = [];
  for (const symbol of symbols) {
    if (symbol === "USDT") {
      out.push({ symbol, rate: formatDec(fx, 12) });
      continue;
    }
    const price = tickers[symbol];
    if (!price) continue;
    const rate = roundDec(mulDec(parseDec(price), fx), 12);
    out.push({ symbol, rate: formatDec(rate, 12) });
  }
  return out;
}

/**
 * Faut-il écrire ce taux ? Nouveau taux, variation ≥ 0,05 %, ou dernier
 * point trop ancien (l'historique alimente la variation 24 h).
 */
export function shouldUpsertRate(
  lastRate: string | null,
  lastAtMs: number | null,
  nextRate: string,
  nowMs: number,
): boolean {
  if (!lastRate || lastAtMs === null) return true;
  if (nowMs - lastAtMs >= MIN_AGE_MS) return true;
  const next = parseDec(nextRate);
  const last = parseDec(lastRate);
  if (cmpDec(next, last) === 0) return false;
  const deltaPct =
    Math.abs(decToNumber(subDec(next, last))) / Math.abs(decToNumber(last)) * 100;
  return deltaPct >= MIN_CHANGE_PCT;
}

/* ------------------------------------------------------------------ */
/* Providers (best-effort, timeout8s, null en cas d'échec)             */
/* ------------------------------------------------------------------ */

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/** Prix USDT par symbole crypto → null si le provider est injoignable. */
export async function fetchBinanceTickers(): Promise<Record<string, string> | null> {
  const pairs = Object.values(BINANCE_PAIRS);
  const url = `${TICKER_URL}?symbols=${encodeURIComponent(JSON.stringify(pairs))}`;
  const json = await fetchJson(url);
  if (!Array.isArray(json)) return null;
  const byPair: Record<string, string> = {};
  for (const row of json as { symbol?: string; lastPrice?: string }[]) {
    if (row.symbol && row.lastPrice) byPair[row.symbol] = row.lastPrice;
  }
  const out: Record<string, string> = {};
  for (const [crypto, pair] of Object.entries(BINANCE_PAIRS)) {
    const price = byPair[pair];
    if (price) out[crypto] = price;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Taux USD → RWF → null si le provider est injoignable. */
export async function fetchUsdtRwf(): Promise<string | null> {
  const json = await fetchJson(FX_URL);
  const rates = (json as { rates?: Record<string, unknown> } | null)?.rates;
  const rwf = rates?.["RWF"];
  if (typeof rwf !== "number" && typeof rwf !== "string") return null;
  const value = String(rwf);
  try {
    const dec = parseDec(value);
    if (decToNumber(dec) <= 0) return null;
    return value;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Synchronisation                                                     */
/* ------------------------------------------------------------------ */

export interface SyncResult {
  ok: boolean;
  updated?: number;
  skipped?: number;
  syncedAt?: string;
  usdtRwf?: string;
  error?: string;
}

/**
 * Une passe de synchronisation complète (jamais throw).
 * `force` (bouton admin) : écrase aussi les taux `MANUAL` ouverts ;
 * sinon un taux saisi manuellement est respecté jusqu'à la prochaine force.
 */
export async function syncMarketRates(opts: { force?: boolean } = {}): Promise<SyncResult> {
  const [tickers, usdtRwf] = await Promise.all([fetchBinanceTickers(), fetchUsdtRwf()]);
  if (!tickers || !usdtRwf) {
    return {
      ok: false,
      error: !tickers
        ? "Binance injoignable — aucun prix crypto récupéré"
        : "Taux USD→RWF injoignable — synchronisation annulée (aucun taux recalculé)",
    };
  }

  try {
    const supabase = createAdminClient();
    const settings = await supabase.from("platform_settings").select("key, value").eq("key", "default_currency");
    const currency = String(settings.data?.[0]?.value ?? "RWF");

    const [cryptoRes, activeRes] = await Promise.all([
      supabase
        .from("cryptocurrencies")
        .select("id, symbol")
        .eq("is_active", true)
        .order("sort_order"),
      supabase
        .from("exchange_rates")
        .select("crypto_id, rate, source, effective_from")
        .eq("quote_currency", currency)
        .is("effective_to", null)
        .lte("effective_from", new Date().toISOString())
        .order("effective_from", { ascending: false }),
    ]);
    if (cryptoRes.error || activeRes.error) {
      return { ok: false, error: "Lecture du catalogue ou des taux impossible" };
    }

    const lastByCrypto = new Map<string, { rate: string; at: string; source: string }>();
    for (const r of activeRes.data ?? []) {
      if (!lastByCrypto.has(r.crypto_id)) {
        lastByCrypto.set(r.crypto_id, { rate: r.rate, at: r.effective_from, source: r.source });
      }
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const symbols = (cryptoRes.data ?? []).map((c) => c.symbol);
    const computed = computeRwfRates(symbols, tickers, usdtRwf);

    let updated = 0;
    let skipped = 0;
    for (const c of cryptoRes.data ?? []) {
      const next = computed.find((r) => r.symbol === c.symbol);
      if (!next) {
        skipped += 1;
        continue;
      }
      const last = lastByCrypto.get(c.id);
      // Taux saisi manuellement : respecté (sauf synchronisation forcée admin)
      if (!opts.force && last?.source === "MANUAL") {
        skipped += 1;
        continue;
      }
      if (
        !shouldUpsertRate(
          last?.rate ?? null,
          last ? Date.parse(last.at) : null,
          next.rate,
          nowMs,
        )
      ) {
        skipped += 1;
        continue;
      }
      const { error: closeErr } = await supabase
        .from("exchange_rates")
        .update({ effective_to: nowIso })
        .eq("crypto_id", c.id)
        .eq("quote_currency", currency)
        .is("effective_to", null);
      if (closeErr) return { ok: false, error: "Clôture du taux précédent impossible" };
      const { error: insErr } = await supabase.from("exchange_rates").insert({
        crypto_id: c.id,
        quote_currency: currency,
        rate: next.rate,
        source: "BINANCE",
      });
      if (insErr) return { ok: false, error: `Écriture du taux ${c.symbol} refusée` };
      updated += 1;
    }

    return { ok: true, updated, skipped, syncedAt: nowIso, usdtRwf };
  } catch (e) {
    return { ok: false, error: `Synchronisation impossible : ${String(e)}` };
  }
}

/** Fraîcheur des taux actifs pour l'indicateur « Live » du catalogue. */
export async function getRatesFreshness(): Promise<{
  syncedAt: string | null;
  sources: string[];
}> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("exchange_rates")
    .select("source, effective_from")
    .is("effective_to", null)
    .lte("effective_from", new Date().toISOString())
    .order("effective_from", { ascending: false })
    .limit(100);
  if (error || !data || data.length === 0) return { syncedAt: null, sources: [] };
  const sources = [...new Set(data.map((r) => r.source))];
  return { syncedAt: data[0].effective_from, sources };
}

/* ------------------------------------------------------------------ */
/* Planificateur serveur (process Node long-lived)                     */
/* ------------------------------------------------------------------ */

/**
 * Enregistre une synchro périodique (2 min) une seule fois par process.
 * Inutile sur Vercel (serverless) : le cron `vercel.json` fait foi.
 * Appelé depuis GET /api/catalog — best-effort, jamais throw.
 */
export function ensureMarketSyncScheduler(): void {
  if (process.env.VERCEL) return;
  const g = globalThis as Record<symbol, unknown>;
  if (g[SCHEDULER_KEY]) return;
  const interval = setInterval(() => {
    void syncMarketRates();
  }, SCHEDULER_INTERVAL_MS);
  // Ne bloque pas la sortie du process (dev server, tests)
  (interval as unknown as { unref?: () => void }).unref?.();
  g[SCHEDULER_KEY] = interval;
}
