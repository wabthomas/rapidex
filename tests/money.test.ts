import { describe, it, expect } from "vitest";
import { computeQuote, assertFiatBounds, assertCryptoBounds, parseDec, cmpDec, formatDec, roundDec } from "@/lib/domain/money";

/**
 * Tests des opérations financières : exactitude décimale,
 * arrondis, frais, bornes.
 */

describe("arithmétique décimale", () => {
  it("parse et formate sans perte", () => {
    expect(formatDec(parseDec("0.001"), 3)).toBe("0.001");
    expect(formatDec(parseDec("135000000"), 2)).toBe("135000000.00");
    expect(formatDec(parseDec("1.5"), 2)).toBe("1.50");
  });

  it("arrondi half-up", () => {
    expect(formatDec(roundDec(parseDec("1.005"), 2), 2)).toBe("1.01");
    expect(formatDec(roundDec(parseDec("1.004"), 2), 2)).toBe("1.00");
    expect(formatDec(roundDec(parseDec("2.675"), 2), 2)).toBe("2.68");
  });

  it("comparaison avec échelles différentes", () => {
    expect(cmpDec(parseDec("1.5"), parseDec("1.50"))).toBe(0);
    expect(cmpDec(parseDec("1.51"), parseDec("1.5"))).toBe(1);
    expect(cmpDec(parseDec("0.0000001"), parseDec("0.1"))).toBe(-1);
  });

  it("rejette les entrées invalides", () => {
    expect(() => parseDec("abc")).toThrow();
    expect(() => parseDec("-5")).toThrow();
    expect(() => parseDec("")).toThrow();
  });
});

describe("calcul du devis (quote)", () => {
  it("USDT : taux, frais 1,5 % et total exacts", () => {
    const q = computeQuote(
      { cryptoAmount: "100", rate: "1355", feePercentage: "1.5", fixedFee: "0", minFeeFloor: "500" },
      "RWF",
    );
    expect(q.grossFiat).toBe("135500.00");
    expect(q.feeFiat).toBe("2032.50"); // 1,5 % de 135 500
    expect(q.totalFiat).toBe("137532.50");
    expect(q.cryptoReceived).toBe("100");
    expect(q.fiatCurrency).toBe("RWF");
  });

  it("plancher de frais appliqué (petits montants)", () => {
    const q = computeQuote(
      { cryptoAmount: "1", rate: "1355", feePercentage: "1.5", minFeeFloor: "500" },
      "RWF",
    );
    expect(q.grossFiat).toBe("1355.00");
    expect(q.feeFiat).toBe("500.00"); // 20,325 → plancher 500
    expect(q.totalFiat).toBe("1855.00");
  });

  it("BTC avec grandes valeurs : pas d'erreur de virgule flottante", () => {
    const q = computeQuote(
      { cryptoAmount: "0.01", rate: "135000000", feePercentage: "1.5", minFeeFloor: "500" },
      "RWF",
    );
    expect(q.grossFiat).toBe("1350000.00");
    expect(q.feeFiat).toBe("20250.00");
    expect(q.totalFiat).toBe("1370250.00");
    expect(q.cryptoReceived).toBe("0.01");
  });

  it("rejette un montant nul ou négatif", () => {
    expect(() =>
      computeQuote({ cryptoAmount: "0", rate: "100" }),
    ).toThrow();
  });

  it("le total = sous-total + frais (invariant)", () => {
    const q = computeQuote({ cryptoAmount: "12.3456", rate: "1355", feePercentage: "1.5", minFeeFloor: "500" });
    const total = Number(q.grossFiat) + Number(q.feeFiat);
    expect(Number(q.totalFiat)).toBeCloseTo(total, 2);
  });
});

describe("bornes de commande", () => {
  it("refuse sous le minimum", () => {
    expect(() => assertFiatBounds("500", "1000", "5000000")).toThrow(/minimum/i);
  });

  it("refuse au-dessus du maximum", () => {
    expect(() => assertFiatBounds("6000000", "1000", "5000000")).toThrow(/maximum/i);
  });

  it("accepte dans les bornes", () => {
    expect(() => assertFiatBounds("5000", "1000", "5000000")).not.toThrow();
  });

  it("bornes crypto", () => {
    expect(() => assertCryptoBounds("0.00001", "0.0001", null)).toThrow();
    expect(() => assertCryptoBounds("1", "0.0001", "10")).not.toThrow();
  });
});
