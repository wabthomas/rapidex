import { apiHandler } from "@/lib/api/http";
import { badRequest } from "@/lib/services/errors";
import { getQuote } from "@/lib/services/pricing";
import { validateWalletAddress } from "@/lib/domain/wallet";

/**
 * GET /api/quote?cryptoSymbol=USDT&networkCode=TRON&cryptoAmount=100[&walletAddress=...]
 * Calcule le récapitulatif en temps réel et (optionnellement) valide l'adresse.
 */
export async function GET(req: Request) {
  return apiHandler(async () => {
    const url = new URL(req.url);
    const cryptoSymbol = url.searchParams.get("cryptoSymbol") ?? "";
    const networkCode = url.searchParams.get("networkCode") ?? "";
    const cryptoAmount = url.searchParams.get("cryptoAmount") ?? "";
    const walletAddress = url.searchParams.get("walletAddress");
    const sideParam = url.searchParams.get("side");
    const side = sideParam === "SELL" ? "SELL" : "BUY";

    if (!cryptoSymbol || !networkCode || !cryptoAmount) {
      throw badRequest("Paramètres requis : cryptoSymbol, networkCode, cryptoAmount");
    }

    const quote = await getQuote({ cryptoSymbol, networkCode, cryptoAmount, side });

    let wallet: { valid: boolean; reason?: string } | null = null;
    if (walletAddress) {
      const w = validateWalletAddress(quote.network.code, walletAddress);
      wallet = { valid: w.valid, reason: w.reason };
    }

    // VENTE : adresse de dépôt de la plateforme (le client n'en fournit pas)
    let depositAddress: string | null = null;
    if (side === "SELL") {
      const { getActiveDepositAddress } = await import("@/lib/services/orders");
      depositAddress = await getActiveDepositAddress(quote.network.id);
      if (!depositAddress) {
        throw badRequest(
          `Aucune adresse de dépôt configurée pour le réseau ${quote.network.code}`,
        );
      }
    }

    return {
      side,
      cryptoAmount: quote.cryptoAmount,
      cryptoReceived: quote.cryptoReceived,
      rate: quote.rate,
      grossFiat: quote.grossFiat,
      feeFiat: quote.feeFiat,
      totalFiat: quote.totalFiat,
      payoutFiat: quote.payoutFiat ?? null,
      rateExpiresAt: quote.rateExpiresAt ?? null,
      fiatCurrency: quote.fiatCurrency,
      feePercentage: quote.feePercentage,
      minOrderFiat: quote.minOrderFiat,
      maxOrderFiat: quote.maxOrderFiat,
      minCrypto: quote.minCrypto,
      maxCrypto: quote.maxCrypto,
      wallet,
      depositAddress,
    };
  });
}
