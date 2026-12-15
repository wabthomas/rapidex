import { apiHandler } from "@/lib/api/http";
import { getCatalog } from "@/lib/services/pricing";

/** GET /api/catalog — cryptomonnaies + réseaux compatibles (formulaire d'achat). */
export async function GET() {
  return apiHandler(async () => {
    const catalog = await getCatalog();
    return {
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
