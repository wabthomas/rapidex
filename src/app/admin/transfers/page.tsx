"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bitcoin, Search, Wallet, Send, CheckCircle2 } from "lucide-react";
import { api, fmtDate, fmtFiat, fmtCrypto, RequestError } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, Alert, Spinner } from "@/components/ui";

interface Item {
  reference: string;
  status: string;
  side: "BUY" | "SELL";
  crypto_symbol: string;
  network_code: string;
  crypto_amount: string;
  total_fiat_amount: string;
  fiat_currency: string;
  payout_momo_number: string | null;
  payout_momo_operator: string | null;
  received_at: string | null;
  created_at: string;
  user_email: string;
}

/** Ligne « vente à créditer » avec les 3 actions du flux SELL. */
function SellRow({
  item,
  onAction,
  busy,
}: {
  item: Item;
  onAction: (reference: string, body: Record<string, unknown>, msg: string) => Promise<void>;
  busy: string | null;
}) {
  const [momoRef, setMomoRef] = useState("");
  const isBusy = busy === item.reference;

  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href={`/admin/orders/${item.reference}`}
            className="font-mono text-sm font-bold text-accent-400 hover:underline"
          >
            {item.reference}
          </Link>
          <p className="text-xs text-slate-400">
            {item.user_email} · {item.payout_momo_operator}{" "}
            <span className="font-mono">{item.payout_momo_number}</span> · reçu le{" "}
            {fmtDate(item.received_at ?? item.created_at)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className="text-sm font-bold">{fmtCrypto(item.crypto_amount, item.crypto_symbol)}</p>
            <p className="text-xs font-bold text-emerald-300">
              {fmtFiat(item.total_fiat_amount, item.fiat_currency)} à créditer
            </p>
          </div>
          <StatusBadge status={item.status} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {item.status === "PAYMENT_RECEIVED" && (
          <button
            disabled={isBusy}
            onClick={() =>
              onAction(
                item.reference,
                { action: "start" },
                "Préparation du crédit ouverte",
              )
            }
            className="btn-accent px-3 py-2 text-xs"
          >
            {isBusy ? <Spinner className="h-3.5 w-3.5" /> : <Wallet size={14} />} Préparer le crédit
          </button>
        )}

        {item.status === "CRYPTO_PROCESSING" && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input !w-auto !py-2 font-mono text-xs"
              placeholder="Réf. opérateur *"
              value={momoRef}
              onChange={(e) => setMomoRef(e.target.value)}
            />
            <button
              disabled={isBusy || momoRef.trim().length < 3}
              onClick={() =>
                onAction(
                  item.reference,
                  { action: "record", momoReference: momoRef.trim() },
                  "Mobile Money envoyé — enregistré",
                )
              }
              className="btn-primary px-3 py-2 text-xs"
            >
              {isBusy ? <Spinner className="h-3.5 w-3.5" /> : <Send size={14} />} Enregistrer
              l&apos;envoi
            </button>
          </div>
        )}

        {(item.status === "CRYPTO_BROADCAST" || item.status === "BLOCKCHAIN_CONFIRMING") && (
          <button
            disabled={isBusy}
            onClick={() =>
              onAction(item.reference, { action: "confirm" }, "Crédit confirmé — terminé")
            }
            className="btn-primary px-3 py-2 text-xs"
          >
            {isBusy ? <Spinner className="h-3.5 w-3.5" /> : <CheckCircle2 size={14} />} Confirmer la
            réception du client
          </button>
        )}

        <Link
          href={`/admin/orders/${item.reference}`}
          className="btn-secondary px-3 py-1.5 text-xs"
        >
          Dossier
        </Link>
      </div>
    </li>
  );
}

/**
 * Centre d'exécution : commandes au paiement confirmé prêtes pour l'envoi crypto (ACHAT)
 * + ventes à créditer en Mobile Money (VENTE).
 */
export default function TransfersPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<{ items: Item[] }>("/api/admin/queues?kind=transfers")
      .then((r) => setItems(r.items))
      .catch((e) => setError(e instanceof RequestError ? e.message : "Chargement impossible"));
  }, []);

  useEffect(load, [load]);

  async function payoutAction(
    reference: string,
    body: Record<string, unknown>,
    msg: string,
  ) {
    setBusy(reference);
    try {
      await api.post(`/api/admin/orders/${reference}/payout`, body);
      load();
      // Toast minimal : la file se recharge à jour
      window.alert(msg);
    } catch (e) {
      window.alert(e instanceof RequestError ? e.message : "Opération impossible");
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!items) return <LoadingBlock label="Chargement de la file d'exécution…" />;

  const filtered = items.filter(
    (i) =>
      i.reference.toLowerCase().includes(search.toLowerCase()) ||
      i.user_email.toLowerCase().includes(search.toLowerCase()),
  );

  const sells = filtered.filter((i) => i.side === "SELL");
  const ready = filtered.filter((i) => i.side !== "SELL" && i.status === "PAYMENT_RECEIVED");
  const inProgress = filtered.filter(
    (i) =>
      i.side !== "SELL" &&
      ["CRYPTO_PROCESSING", "CRYPTO_BROADCAST", "BLOCKCHAIN_CONFIRMING"].includes(i.status),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Bitcoin size={26} className="text-accent-500" />
          <div>
            <h1 className="text-2xl font-black text-slate-50">Centre d&apos;exécution</h1>
            <p className="text-sm text-slate-400">
              {ready.length} achat(s) à envoyer · {sells.length} vente(s) à créditer ·{" "}
              {inProgress.length} en cours
            </p>
          </div>
        </div>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="Rechercher…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <Alert kind="warning">
        Aucun envoi ni crédit sans validation préalable. Enregistrez uniquement des opérations
        réelles : TXID exact pour la crypto, référence opérateur pour Mobile Money.
      </Alert>

      {/* Ventes à créditer (SELL) */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-800 px-5 py-3.5 font-bold text-slate-50">
          Ventes à créditer — Mobile Money ({sells.length})
        </div>
        {sells.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-400">
            Aucune vente en attente de crédit ✓
          </p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {sells.map((i) => (
              <SellRow key={i.reference} item={i} onAction={payoutAction} busy={busy} />
            ))}
          </ul>
        )}
      </section>

      {/* Prêtes (ACHAT) */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-800 px-5 py-3.5 font-bold text-slate-50">
          Paiements confirmés — prêtes pour l&apos;envoi ({ready.length})
        </div>
        {ready.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-400">
            Aucune commande en attente d&apos;envoi ✓
          </p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {ready.map((i) => (
              <li key={i.reference} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <Link href={`/admin/orders/${i.reference}`} className="font-mono text-sm font-bold text-accent-400 hover:underline">
                    {i.reference}
                  </Link>
                  <p className="text-xs text-slate-400">
                    {i.user_email} · confirmé le {fmtDate(i.received_at ?? i.created_at)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold">{fmtCrypto(i.crypto_amount, i.crypto_symbol)}</p>
                  <p className="text-xs text-slate-400">
                    {fmtFiat(i.total_fiat_amount, i.fiat_currency)} · {i.network_code}
                  </p>
                </div>
                <Link href={`/admin/orders/${i.reference}`} className="btn-accent px-3 py-2 text-xs">
                  Exécuter
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* En cours (ACHAT) */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-800 px-5 py-3.5 font-bold text-slate-50">
          Transferts en cours de confirmation ({inProgress.length})
        </div>
        {inProgress.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-400">Aucun transfert en cours.</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {inProgress.map((i) => (
              <li key={i.reference} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <Link href={`/admin/orders/${i.reference}`} className="font-mono text-sm font-bold text-accent-400 hover:underline">
                    {i.reference}
                  </Link>
                  <p className="text-xs text-slate-400">{i.user_email}</p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusBadge status={i.status} />
                  <Link href={`/admin/orders/${i.reference}`} className="btn-secondary px-3 py-1.5 text-xs">
                    Suivre
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
