import { apiHandler } from "@/lib/api/http";
import { getCatalog, getMarkets } from "@/lib/services/pricing";
import { ensureMarketSyncScheduler, getRatesFreshness } from "@/lib/services/market-sync";

/** GET /api/catalog — cryptomonnaies + réseaux compatibles + marchés (taux, var. 24 h). */
export async function GET() {
  // Synchro périodique des taux (process long-lived ; sur Vercel : cron dédié)
  ensureMarketSyncScheduler();
  return apiHandler(async () => {
    const [catalog, markets, freshness] = await Promise.all([
      getCatalog(),
      getMarkets(),
      getRatesFreshness(),
    ]);
    return {
      markets,
      syncedAt: freshness.syncedAt,
      sources: freshness.sources,
      cryptocurrencies: catalog.cryptocurrencies.map((c) => ({
        id: c.id,
        symbol: c.symbol,
        name: c.name,
        decimals: c.decimals,
        minOrderAmount: c.min_order_amount,
        maxOrderAmount: c.max_order_amount,
        networks: catalog.networks
          .filter((n) => n.crypto_id === c.id)
          .map((n) => ({
            id: n.id,
            code: n.code,
            name: n.name,
            chainType: n.chain_type,
            contractAddress: n.contract_address,
          })),
      })),
    };
  });
}
