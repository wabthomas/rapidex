import { describe, it, expect, afterEach, vi } from "vitest";
import {
  computeRwfRates,
  shouldUpsertRate,
  fetchBinanceTickers,
  fetchUsdtRwf,
  BINANCE_PAIRS,
} from "@/lib/services/market-sync";

describe("computeRwfRates", () => {
  it("multiplie le prix USDT par le taux USD→RWF (décimal exact)", () => {
    const out = computeRwfRates(
      ["BTC", "ETH"],
      { BTC: "50000.10", ETH: "3000.25" },
      "1300.50",
    );
    const btc = out.find((r) => r.symbol === "BTC");
    expect(btc?.rate).toBe("65025130.050000000000"); // 50000.10 × 1300.50
    const eth = out.find((r) => r.symbol === "ETH");
    expect(eth?.rate).toBe("3901825.125000000000"); // 3000.25 × 1300.50
  });

  it("USDT (stable) = taux FX directement", () => {
    const out = computeRwfRates(["USDT"], {}, "1300.50");
    expect(out).toEqual([{ symbol: "USDT", rate: "1300.500000000000" }]);
  });

  it("ignore un symbole sans ticker (jamais de prix fabriqué)", () => {
    const out = computeRwfRates(["BTC", "SOL"], { BTC: "50000" }, "1300");
    expect(out.map((r) => r.symbol)).toEqual(["BTC"]);
  });

  it("multiplie sans arrondi parasite (précision BigInt)", () => {
    // 0.1 × 3 = 0.3 exactement — un float donnerait 0.30000000000000004
    const out = computeRwfRates(["USDC"], { USDC: "0.1" }, "3");
    expect(out[0].rate).toBe("0.300000000000");
  });
});

describe("shouldUpsertRate", () => {
  const now = 1_800_000_000_000;

  it("premier taux → toujours écrire", () => {
    expect(shouldUpsertRate(null, null, "100", now)).toBe(true);
  });

  it("variation faible et récente → pas d'écriture (anti-bruit)", () => {
    // +0,01 % < seuil0,05 %
    expect(shouldUpsertRate("1000000", now - 60_000, "1000100", now)).toBe(false);
    expect(shouldUpsertRate("1000000", now - 60_000, "1000000", now)).toBe(false);
  });

  it("variation ≥ 0,05 % → écriture", () => {
    expect(shouldUpsertRate("1000000", now - 60_000, "1000500", now)).toBe(true);
    expect(shouldUpsertRate("1000000", now - 60_000, "999400", now)).toBe(true);
  });

  it("point de plus de5 min → écriture même sans variation", () => {
    expect(shouldUpsertRate("1000000", now - 5 * 60_000 - 1, "1000000", now)).toBe(true);
  });
});

describe("fetchBinanceTickers", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("mappe les paires Binance vers les symboles crypto", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json([
          { symbol: "BTCUSDT", lastPrice: "50000.12" },
          { symbol: "ETHUSDT", lastPrice: "3000.50" },
        ]),
      ),
    );
    const out = await fetchBinanceTickers();
    expect(out).toEqual({ BTC: "50000.12", ETH: "3000.50" });
    // Le fetch inclut bien toutes les paires attendues
    const url = (fetch as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    for (const pair of Object.values(BINANCE_PAIRS)) {
      expect(url).toContain(pair);
    }
  });

  it("réponse vide ou invalide → null (aucun état partiel)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json([])),
    );
    expect(await fetchBinanceTickers()).toBeNull();
  });

  it("provider injoignable → null (jamais throw)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    expect(await fetchBinanceTickers()).toBeNull();
  });
});

describe("fetchUsdtRwf", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lit rates.RWF de l'API FX", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ rates: { RWF: 1300.45, USD: 1 } })),
    );
    expect(await fetchUsdtRwf()).toBe("1300.45");
  });

  it("FX absent ou nul → null (on ne recalcule jamais sans devise)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rates: { USD: 1 } })));
    expect(await fetchUsdtRwf()).toBeNull();

    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rates: { RWF: 0 } })));
    expect(await fetchUsdtRwf()).toBeNull();
  });

  it("provider injoignable → null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("timeout");
      }),
    );
    expect(await fetchUsdtRwf()).toBeNull();
  });
});
