"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, AlertTriangle, Info, Copy, ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { api, fmtFiat, RequestError } from "@/lib/api-client";
import { validateWalletAddress } from "@/lib/domain/wallet";
import { Alert, LoadingBlock, Spinner, cn } from "@/components/ui";
import { CryptoIcon } from "@/components/crypto-icon";

interface CatalogCrypto {
  id: string;
  symbol: string;
  name: string;
  decimals: number;
  minOrderAmount: string;
  maxOrderAmount: string | null;
  networks: { id: string; code: string; name: string }[];
}

interface Quote {
  side: "BUY" | "SELL";
  cryptoAmount: string;
  cryptoReceived: string;
  rate: string;
  grossFiat: string;
  feeFiat: string;
  totalFiat: string;
  payoutFiat: string | null;
  rateExpiresAt: string | null;
  fiatCurrency: string;
  feePercentage: string;
  minOrderFiat: string;
  maxOrderFiat: string;
  minCrypto: string;
  maxCrypto: string | null;
  wallet: { valid: boolean; reason?: string } | null;
  depositAddress: string | null;
}

const MOMO_OPERATORS = [
  { code: "MTN", label: "MTN MoMo" },
  { code: "AIRTEL", label: "Airtel Money" },
  { code: "TIGO", label: "Tigo Pesa" },
  { code: "ORANGE", label: "Orange Money" },
  { code: "MIXX", label: "Mixx by Yas" },
];

export default function BuyPage() {
  return (
    <Suspense fallback={<LoadingBlock label="Chargement…" />}>
      <BuyForm />
    </Suspense>
  );
}

function BuyForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [side, setSide] = useState<"BUY" | "SELL">(
    searchParams.get("side") === "SELL" ? "SELL" : "BUY",
  );
  const [catalog, setCatalog] = useState<CatalogCrypto[] | null>(null);
  const [symbol, setSymbol] = useState(searchParams.get("crypto") ?? "USDT");
  const [networkCode, setNetworkCode] = useState("TRON");
  const [amount, setAmount] = useState("");
  const [address, setAddress] = useState("");
  const [addressConfirmed, setAddressConfirmed] = useState(false);
  const [depositRead, setDepositRead] = useState(false);
  const [payoutNumber, setPayoutNumber] = useState("");
  const [payoutOperator, setPayoutOperator] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const isSell = side === "SELL";

  useEffect(() => {
    api
      .get<{ cryptocurrencies: CatalogCrypto[] }>("/api/catalog")
      .then((c) => setCatalog(c.cryptocurrencies))
      .catch(() => setQuoteError("Catalogue indisponible"));
  }, []);

  const crypto = useMemo(
    () => catalog?.find((c) => c.symbol === symbol) ?? null,
    [catalog, symbol],
  );
  const networks = crypto?.networks ?? [];

  // Le réseau reste compatible avec la crypto choisie
  useEffect(() => {
    if (networks.length > 0 && !networks.some((n) => n.code === networkCode)) {
      setNetworkCode(networks[0].code);
    }
  }, [networks, networkCode]);

  const walletCheck =
    !isSell && address ? validateWalletAddress(networkCode, address) : null;

  // Devis en temps réel (debounce)
  const fetchQuote = useCallback(async () => {
    if (!amount || Number(amount) <= 0 || !networkCode) {
      setQuote(null);
      return;
    }
    try {
      const q = await api.get<Quote>(
        `/api/quote?side=${side}&cryptoSymbol=${encodeURIComponent(symbol)}&networkCode=${encodeURIComponent(networkCode)}&cryptoAmount=${encodeURIComponent(amount)}`,
      );
      setQuote(q);
      setQuoteError(null);
    } catch (e) {
      setQuote(null);
      setQuoteError(e instanceof RequestError ? e.message : "Devis indisponible");
    }
  }, [amount, networkCode, symbol, side]);

  useEffect(() => {
    const t = setTimeout(fetchQuote, 400);
    return () => clearTimeout(t);
  }, [fetchQuote]);

  function switchSide(next: "BUY" | "SELL") {
    if (next === side) return;
    setSide(next);
    setQuote(null);
    setQuoteError(null);
    setSubmitError(null);
    setDepositRead(false);
    setAddressConfirmed(false);
  }

  async function copyDeposit() {
    if (!quote?.depositAddress) return;
    try {
      await navigator.clipboard.writeText(quote.depositAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard indisponible */
    }
  }

  async function submit() {
    setSubmitError(null);
    try {
      if (isSell) {
        if (!quote?.depositAddress) {
          setSubmitError("Adresse de dépôt indisponible — réessayez");
          return;
        }
        if (!depositRead) {
          setSubmitError("Confirmez avoir copié l'adresse de dépôt de la plateforme");
          return;
        }
        if (payoutNumber.trim().length < 6) {
          setSubmitError("Numéro Mobile Money invalide (6 chiffres minimum)");
          return;
        }
        if (!payoutOperator) {
          setSubmitError("Choisissez l'opérateur Mobile Money");
          return;
        }
      } else {
        if (!walletCheck?.valid) {
          setSubmitError(walletCheck?.reason ?? "Adresse de portefeuille invalide");
          return;
        }
        if (!addressConfirmed) {
          setSubmitError("Confirmez l'adresse du portefeuille destinataire");
          return;
        }
      }

      setLoading(true);
      const res = await api.post<{ reference: string }>("/api/orders", {
        side,
        cryptoSymbol: symbol,
        networkCode,
        cryptoAmount: amount,
        ...(isSell
          ? {
              payoutMomoNumber: payoutNumber.trim(),
              payoutMomoOperator: payoutOperator,
            }
          : { walletAddress: address.trim() }),
      });
      router.push(`/orders/${res.reference}`);
    } catch (e) {
      setSubmitError(e instanceof RequestError ? e.message : "Création impossible");
    } finally {
      setLoading(false);
    }
  }

  if (!catalog) return <LoadingBlock label="Chargement du catalogue…" />;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-black text-slate-50">
          {isSell ? "Vendre des cryptomonnaies" : "Acheter des cryptomonnaies"}
        </h1>
        <p className="text-sm text-slate-400">
          {isSell
            ? "Envoyez votre crypto, recevez du Mobile Money"
            : "Paiement par Mobile Money · vérification manuelle sécurisée"}
        </p>
      </div>

      {/* Segmented Acheter / Vendre */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-800 bg-slate-900 p-1.5">
        <button
          type="button"
          onClick={() => switchSide("BUY")}
          className={cn(
            "flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition",
            !isSell ? "bg-accent-600 text-white" : "text-slate-400 hover:text-slate-200",
          )}
        >
          <ArrowDownToLine size={16} aria-hidden /> Acheter
        </button>
        <button
          type="button"
          onClick={() => switchSide("SELL")}
          className={cn(
            "flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition",
            isSell ? "bg-orange-500 text-white" : "text-slate-400 hover:text-slate-200",
          )}
        >
          <ArrowUpFromLine size={16} aria-hidden /> Vendre
        </button>
      </div>

      {submitError && <Alert kind="error">{submitError}</Alert>}
      {quoteError && <Alert kind="warning">{quoteError}</Alert>}

      <div className="card space-y-5 p-5">
        {/* Crypto */}
        <div>
          <label className="label" htmlFor="crypto">Cryptomonnaie</label>
          <div className="grid grid-cols-3 gap-2">
            {catalog.map((c) => (
              <button
                key={c.symbol}
                type="button"
                onClick={() => setSymbol(c.symbol)}
                className={`flex flex-col items-center gap-1 rounded-xl border px-3 py-2.5 text-sm font-bold transition ${
                  c.symbol === symbol
                    ? "border-accent-500 bg-accent-500/10 text-accent-300"
                    : "border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-600"
                }`}
              >
                <CryptoIcon symbol={c.symbol} size={26} />
                {c.symbol}
                <span className="text-[10px] font-normal text-slate-500">{c.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Réseau */}
        <div>
          <label className="label" htmlFor="network">Réseau blockchain</label>
          <select
            id="network"
            className="input"
            value={networkCode}
            onChange={(e) => setNetworkCode(e.target.value)}
          >
            {networks.map((n) => (
              <option key={n.code} value={n.code}>
                {n.name} ({n.code})
              </option>
            ))}
          </select>
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-400">
            <Info size={13} className="mt-0.5 shrink-0" />
            {isSell
              ? "La crypto doit impérativement circuler sur ce réseau : un envoi sur un autre réseau est irrécupérable."
              : "L'adresse saisie doit appartenir au réseau sélectionné, sans quoi les fonds seraient perdus."}
          </p>
        </div>

        {/* Montant */}
        <div>
          <label className="label" htmlFor="amount">
            Montant de {symbol} {isSell ? "à vendre" : "souhaité"}
          </label>
          <div className="relative">
            <input
              id="amount"
              type="text"
              inputMode="decimal"
              className="input pr-16"
              placeholder={crypto?.minOrderAmount ?? "0.00"}
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-500">
              {symbol}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Minimum : {crypto?.minOrderAmount} {symbol}
            {crypto?.maxOrderAmount ? ` · Maximum : ${crypto.maxOrderAmount} ${symbol}` : ""}
          </p>
        </div>

        {/* ---- ACHAT : adresse destinataire ---- */}
        {!isSell && (
          <div>
            <label className="label" htmlFor="address">Adresse du portefeuille destinataire</label>
            <input
              id="address"
              className="input font-mono text-xs"
              placeholder="Votre adresse sur le réseau sélectionné"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setAddressConfirmed(false);
              }}
              spellCheck={false}
            />
            {walletCheck && (
              <p
                className={`mt-1.5 flex items-center gap-1.5 text-xs ${
                  walletCheck.valid ? "text-emerald-400" : "text-red-400"
                }`}
              >
                {walletCheck.valid ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                {walletCheck.valid ? "Adresse valide pour ce réseau" : walletCheck.reason}
              </p>
            )}
            {walletCheck?.valid && (
              <label className="mt-2 flex cursor-pointer items-start gap-2 text-xs text-slate-400">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-slate-600 text-accent-600"
                  checked={addressConfirmed}
                  onChange={(e) => setAddressConfirmed(e.target.checked)}
                />
                Je confirme que cette adresse est correcte et m&apos;appartient. Toute erreur
                d&apos;adresse entraîne une perte définitive des fonds.
              </label>
            )}
          </div>
        )}

        {/* ---- VENTE : adresse de dépôt plateforme ---- */}
        {isSell && (
          <>
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-cyan-300">
                Adresse de dépôt {symbol} · réseau {networkCode}
              </p>
              {quote?.depositAddress ? (
                <>
                  <p className="mt-2 break-all font-mono text-xs leading-relaxed text-slate-100">
                    {quote.depositAddress}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={copyDeposit} className="btn-secondary !px-3 !py-1.5 text-xs">
                      <Copy size={13} aria-hidden /> {copied ? "Copié ✓" : "Copier"}
                    </button>
                  </div>
                  <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-slate-600 text-orange-500"
                      checked={depositRead}
                      onChange={(e) => setDepositRead(e.target.checked)}
                    />
                    J&apos;ai copié cette adresse et n&apos;enverrai la crypto qu&apos;à celle-ci, sur
                    le réseau {networkCode} uniquement.
                  </label>
                </>
              ) : (
                <p className="mt-2 text-xs text-slate-400">
                  {quote
                    ? "Adresse de dépôt indisponible — vérifiez le réseau."
                    : "Entrez un montant pour obtenir l'adresse de dépôt."}
                </p>
              )}
            </div>

            {/* Coordonnées Mobile Money de sortie */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="payoutNumber">
                  Numéro Mobile Money à créditer
                </label>
                <input
                  id="payoutNumber"
                  type="tel"
                  inputMode="tel"
                  className="input"
                  placeholder="07XXXXXXXX"
                  value={payoutNumber}
                  onChange={(e) => setPayoutNumber(e.target.value.replace(/[^\d+ ]/g, ""))}
                />
              </div>
              <div>
                <label className="label" htmlFor="payoutOperator">Opérateur</label>
                <select
                  id="payoutOperator"
                  className="input"
                  value={payoutOperator}
                  onChange={(e) => setPayoutOperator(e.target.value)}
                >
                  <option value="">Choisir…</option>
                  {MOMO_OPERATORS.map((o) => (
                    <option key={o.code} value={o.code}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="flex items-start gap-1.5 text-xs text-slate-400">
              <Info size={13} className="mt-0.5 shrink-0" />
              Le crédit est effectué après vérification du dépôt sur la blockchain et validation
              par un agent. Aucune clé privée n&apos;est jamais demandée.
            </p>
          </>
        )}
      </div>

      {/* Récapitulatif */}
      {quote && (
        <div className="card p-5">
          <h2 className="font-bold text-slate-50">
            {isSell ? "Récapitulatif de la vente" : "Récapitulatif avant validation"}
          </h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            {isSell ? (
              <>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Vous vendez</dt>
                  <dd className="font-bold text-slate-50">
                    {quote.cryptoAmount} {symbol}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Taux appliqué</dt>
                  <dd className="font-medium text-slate-300">
                    1 {symbol} = {Number(quote.rate).toLocaleString("fr-FR")} {quote.fiatCurrency}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Montant brut</dt>
                  <dd className="font-medium">{fmtFiat(quote.grossFiat, quote.fiatCurrency)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Frais de service ({quote.feePercentage}%)</dt>
                  <dd className="font-medium">− {fmtFiat(quote.feeFiat, quote.fiatCurrency)}</dd>
                </div>
                <div className="mt-2 flex justify-between border-t border-slate-800 pt-3 text-base">
                  <dt className="font-bold text-slate-50">Vous recevez (net)</dt>
                  <dd className="font-black text-emerald-400">
                    {fmtFiat(quote.payoutFiat ?? "0", quote.fiatCurrency)}
                  </dd>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Vous recevez</dt>
                  <dd className="font-bold text-slate-50">
                    {quote.cryptoReceived} {symbol}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Taux appliqué</dt>
                  <dd className="font-medium text-slate-300">
                    1 {symbol} = {Number(quote.rate).toLocaleString("fr-FR")} {quote.fiatCurrency}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Sous-total</dt>
                  <dd className="font-medium">{fmtFiat(quote.grossFiat, quote.fiatCurrency)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Frais de service ({quote.feePercentage}%)</dt>
                  <dd className="font-medium">{fmtFiat(quote.feeFiat, quote.fiatCurrency)}</dd>
                </div>
                <div className="mt-2 flex justify-between border-t border-slate-800 pt-3 text-base">
                  <dt className="font-bold text-slate-50">Total à payer</dt>
                  <dd className="font-black text-accent-400">
                    {fmtFiat(quote.totalFiat, quote.fiatCurrency)}
                  </dd>
                </div>
              </>
            )}
          </dl>
          <button onClick={submit} disabled={loading || !quote} className="btn-primary mt-5 w-full">
            {loading && <Spinner className="h-4 w-4 text-white" />}
            {isSell
              ? "Créer la vente et recevoir les instructions"
              : "Valider et recevoir les instructions"}
          </button>
          <p className="mt-3 text-center text-xs text-slate-500">
            {isSell
              ? "Le taux reste valable jusqu'à confirmation du dépôt (délai affiché à l'étape suivante)."
              : "Le taux est figé à cette étape. Délai de paiement : 30 minutes après confirmation."}
          </p>
        </div>
      )}
    </div>
  );
}
