/**
 * Arithmétique décimale exacte (BigInt) — aucune opération en virgule
 * flottante sur les montants financiers.
 *
 * Convention : les montants fiat sont sortis à 2 décimales (unités mineures),
 * les montants crypto à la précision demandée par le client (≤ 18 décimales).
 */

export interface Dec {
  v: bigint;
  scale: number;
}

const DEC_RE = /^\d+(\.\d+)?$/;

/** Analyse une chaîne décimale strictement non négative. */
export function parseDec(input: string | number): Dec {
  const s = typeof input === "number" ? numberToSafeString(input) : input.trim();
  if (!DEC_RE.test(s)) {
    throw new Error(`Montant décimal invalide : "${input}"`);
  }
  const [intPart, fracPart = ""] = s.split(".");
  return { v: BigInt(intPart + fracPart), scale: fracPart.length };
}

function numberToSafeString(n: number): string {
  if (!Number.isFinite(n) || n < 0) throw new Error(`Montant invalide : ${n}`);
  // Évite l'exposant scientifique et les artefacts binaires
  return n.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 18 });
}

function align(a: Dec, b: Dec): [Dec, Dec] {
  const scale = Math.max(a.scale, b.scale);
  return [padTo(a, scale), padTo(b, scale)];
}

function padTo(a: Dec, scale: number): Dec {
  if (a.scale >= scale) return a;
  const factor = 10n ** BigInt(scale - a.scale);
  return { v: a.v * factor, scale };
}

export function addDec(a: Dec, b: Dec): Dec {
  const [x, y] = align(a, b);
  return { v: x.v + y.v, scale: x.scale };
}

export function subDec(a: Dec, b: Dec): Dec {
  const [x, y] = align(a, b);
  return { v: x.v - y.v, scale: x.scale };
}

export function mulDec(a: Dec, b: Dec): Dec {
  return { v: a.v * b.v, scale: a.scale + b.scale };
}

export function cmpDec(a: Dec, b: Dec): number {
  const [x, y] = align(a, b);
  return x.v === y.v ? 0 : x.v > y.v ? 1 : -1;
}

/** Division entière par un entier (garde la précision courante). */
export function divDecByInt(a: Dec, d: bigint): Dec {
  if (d === 0n) throw new Error("Division par zéro");
  return { v: a.v / d, scale: a.scale };
}

/** Arrondi « half-up » vers `scale` décimales. */
export function roundDec(a: Dec, scale: number): Dec {
  if (scale >= a.scale) return padTo(a, scale);
  const drop = a.scale - scale;
  const factor = 10n ** BigInt(drop);
  const q = a.v / factor;
  const r = a.v % factor;
  const half = factor / 2n;
  const rounded = r * 2n >= factor ? q + 1n : q;
  void half;
  return { v: rounded, scale };
}

/** Formatage avec `scale` décimales garanties (zéros de remplissage). */
export function formatDec(a: Dec, scale?: number): string {
  const target = scale ?? a.scale;
  const d = padTo(roundDec(a, target), target);
  const neg = d.v < 0n;
  const abs = neg ? -d.v : d.v;
  const s = abs.toString().padStart(target + 1, "0");
  const intPart = s.slice(0, s.length - target) || "0";
  const fracPart = target > 0 ? "." + s.slice(s.length - target) : "";
  return (neg ? "-" : "") + intPart + fracPart;
}

export function decToNumber(a: Dec): number {
  return Number(formatDec(a, a.scale));
}

// ============================================================
// Tarification
// ============================================================

export interface QuoteInput {
  /** Montant de crypto souhaité (client recevra exactement ce montant) */
  cryptoAmount: string;
  /** Taux : 1 crypto = rate unités fiat */
  rate: string;
  /** Pourcentage de frais de service (ex. "1.5") */
  feePercentage?: string;
  /** Frais fixes additionnels en fiat */
  fixedFee?: string;
  /** Plancher de frais en fiat */
  minFeeFloor?: string;
}

export interface Quote {
  cryptoAmount: string;
  cryptoReceived: string;
  rate: string;
  grossFiat: string;
  feeFiat: string;
  totalFiat: string;
  fiatCurrency: string;
}

/**
 * Calcule le récapitulatif d'une commande :
 *   total = arrondi(crypto × taux) + frais, frais = max(pct + fixe, plancher)
 */
export function computeQuote(input: QuoteInput, fiatCurrency = "RWF"): Quote {
  const crypto = parseDec(input.cryptoAmount);
  if (crypto.v <= 0n) throw new Error("Le montant de crypto doit être supérieur à 0");
  const rate = parseDec(input.rate);
  if (rate.v <= 0n) throw new Error("Le taux doit être supérieur à 0");

  const gross = roundDec(mulDec(crypto, rate), 2);

  const pct = parseDec(input.feePercentage ?? "0");
  const pctFee = roundDec(divDecByInt(mulDec(gross, pct), 100n), 2);
  const fixed = roundDec(parseDec(input.fixedFee ?? "0"), 2);
  const floor = roundDec(parseDec(input.minFeeFloor ?? "0"), 2);

  let fee = addDec(pctFee, fixed);
  if (cmpDec(fee, floor) < 0) fee = floor;

  const total = addDec(gross, fee);

  return {
    cryptoAmount: formatDec(crypto, crypto.scale),
    cryptoReceived: formatDec(crypto, crypto.scale),
    rate: formatDec(rate, rate.scale),
    grossFiat: formatDec(gross, 2),
    feeFiat: formatDec(fee, 2),
    totalFiat: formatDec(total, 2),
    fiatCurrency,
  };
}

/**
 * Calcul du récapitulatif d'une VENTE (crypto → Mobile Money) :
 *   brut = arrondi(crypto × taux), frais identiques au BUY,
 *   montant crédité au client (payout) = brut − frais.
 * Erreur si les frais dépassent la valeur (montant trop faible).
 */
export function computeSellQuote(input: QuoteInput, fiatCurrency = "RWF"): Quote & { payoutFiat: string } {
  const base = computeQuote(input, fiatCurrency);
  const gross = parseDec(base.grossFiat);
  const fee = parseDec(base.feeFiat);
  if (cmpDec(gross, fee) <= 0) {
    throw new Error("Montant de vente trop faible : les frais dépassent la valeur du crypto");
  }
  const payout = subDec(gross, fee);
  return { ...base, payoutFiat: formatDec(payout, 2) };
}

/** Vérifie qu'un montant fiat respecte les bornes min/max de la plateforme. */
export function assertFiatBounds(totalFiat: string, min: string, max: string): void {
  const t = parseDec(totalFiat);
  if (cmpDec(t, parseDec(min)) < 0) {
    throw new Error(`Le montant total est inférieur au minimum autorisé (${min})`);
  }
  if (cmpDec(t, parseDec(max)) > 0) {
    throw new Error(`Le montant total dépasse le maximum autorisé (${max})`);
  }
}

/** Bornes crypto d'un actif (min/max order). */
export function assertCryptoBounds(amount: string, min: string, max?: string | null): void {
  const a = parseDec(amount);
  if (min && cmpDec(a, parseDec(min)) < 0) {
    throw new Error(`Montant minimum : ${min}`);
  }
  if (max && cmpDec(a, parseDec(max)) > 0) {
    throw new Error(`Montant maximum : ${max}`);
  }
}
