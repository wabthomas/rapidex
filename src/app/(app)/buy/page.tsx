"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, AlertTriangle, Info } from "lucide-react";
import { api, fmtFiat, RequestError } from "@/lib/api-client";
import { validateWalletAddress } from "@/lib/domain/wallet";
import { Alert, LoadingBlock, Spinner } from "@/components/ui";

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
  cryptoAmount: string;
  cryptoReceived: string;
  rate: string;
  grossFiat: string;
  feeFiat: string;
  totalFiat: string;
  fiatCurrency: string;
  feePercentage: string;
  minOrderFiat: string;
  maxOrderFiat: string;
  minCrypto: string;
  maxCrypto: string | null;
  wallet: { valid: boolean; reason?: string } | null;
}

export default function BuyPage() {
  const router = useRouter();
  const [catalog, setCatalog] = useState<CatalogCrypto[] | null>(null);
  const [symbol, setSymbol] = useState("USDT");
  const [networkCode, setNetworkCode] = useState("TRON");
  const [amount, setAmount] = useState("");
  const [address, setAddress] = useState("");
  const [addressConfirmed, setAddressConfirmed] = useState(false);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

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

  const walletCheck = address ? validateWalletAddress(networkCode, address) : null;

  // Devis en temps réel (debounce)
  const fetchQuote = useCallback(async () => {
    if (!amount || Number(amount) <= 0 || !networkCode) {
      setQuote(null);
      return;
    }
    try {
      const q = await api.get<Quote>(
        `/api/quote?cryptoSymbol=${encodeURIComponent(symbol)}&networkCode=${encodeURIComponent(networkCode)}&cryptoAmount=${encodeURIComponent(amount)}`,
      );
      setQuote(q);
      setQuoteError(null);
    } catch (e) {
      setQuote(null);
      setQuoteError(e instanceof RequestError ? e.message : "Devis indisponible");
    }
  }, [amount, networkCode, symbol]);

  useEffect(() => {
    const t = setTimeout(fetchQuote, 400);
    return () => clearTimeout(t);
  }, [fetchQuote]);

  async function submit() {
    setSubmitError(null);
    if (!walletCheck?.valid) {
      setSubmitError(walletCheck?.reason ?? "Adresse de portefeuille invalide");
      return;
    }
    if (!addressConfirmed) {
      setSubmitError("Confirmez l'adresse du portefeuille destinataire");
      return;
    }
    setLoading(true);
    try {
      const res = await api.post<{ reference: string }>("/api/orders", {
        cryptoSymbol: symbol,
        networkCode,
        cryptoAmount: amount,
        walletAddress: address.trim(),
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
        <h1 className="text-2xl font-black text-navy-900">Acheter des cryptomonnaies</h1>
        <p className="text-sm text-slate-500">
          Paiement par Mobile Money · vérification manuelle sécurisée
        </p>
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
                className={`rounded-xl border px-3 py-2.5 text-sm font-bold transition ${
                  c.symbol === symbol
                    ? "border-accent-500 bg-accent-500/10 text-accent-700"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                {c.symbol}
                <span className="block text-[10px] font-normal text-slate-400">{c.name}</span>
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
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-slate-500">
            <Info size={13} className="mt-0.5 shrink-0" />
            L&apos;adresse saisie doit appartenir au réseau sélectionné, sans quoi les fonds seraient perdus.
          </p>
        </div>

        {/* Montant */}
        <div>
          <label className="label" htmlFor="amount">Montant de {symbol} souhaité</label>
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
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
              {symbol}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Minimum : {crypto?.minOrderAmount} {symbol}
            {crypto?.maxOrderAmount ? ` · Maximum : ${crypto.maxOrderAmount} ${symbol}` : ""}
          </p>
        </div>

        {/* Adresse */}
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
                walletCheck.valid ? "text-emerald-600" : "text-red-600"
              }`}
            >
              {walletCheck.valid ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
              {walletCheck.valid ? "Adresse valide pour ce réseau" : walletCheck.reason}
            </p>
          )}
          {walletCheck?.valid && (
            <label className="mt-2 flex cursor-pointer items-start gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-accent-600"
                checked={addressConfirmed}
                onChange={(e) => setAddressConfirmed(e.target.checked)}
              />
              Je confirme que cette adresse est correcte et m&apos;appartient. Toute erreur d&apos;adresse
              entraîne une perte définitive des fonds.
            </label>
          )}
        </div>
      </div>

      {/* Récapitulatif */}
      {quote && (
        <div className="card p-5">
          <h2 className="font-bold text-navy-900">Récapitulatif avant validation</h2>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-slate-500">Vous recevez</dt>
              <dd className="font-bold text-navy-900">
                {quote.cryptoReceived} {symbol}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Taux appliqué</dt>
              <dd className="font-medium text-slate-700">
                1 {symbol} = {Number(quote.rate).toLocaleString("fr-FR")} {quote.fiatCurrency}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Sous-total</dt>
              <dd className="font-medium">{fmtFiat(quote.grossFiat, quote.fiatCurrency)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Frais de service ({quote.feePercentage}%)</dt>
              <dd className="font-medium">{fmtFiat(quote.feeFiat, quote.fiatCurrency)}</dd>
            </div>
            <div className="mt-2 flex justify-between border-t border-slate-100 pt-3 text-base">
              <dt className="font-bold text-navy-900">Total à payer</dt>
              <dd className="font-black text-accent-600">
                {fmtFiat(quote.totalFiat, quote.fiatCurrency)}
              </dd>
            </div>
          </dl>
          <button onClick={submit} disabled={loading || !quote} className="btn-primary mt-5 w-full">
            {loading && <Spinner className="h-4 w-4 text-white" />}
            Valider et recevoir les instructions
          </button>
          <p className="mt-3 text-center text-xs text-slate-400">
            Le taux est figé à cette étape. Délai de paiement : 30 minutes après confirmation.
          </p>
        </div>
      )}
    </div>
  );
}
