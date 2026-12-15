"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bitcoin, Search } from "lucide-react";
import { api, fmtDate, fmtFiat, fmtCrypto, RequestError } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, Alert } from "@/components/ui";

interface Item {
  reference: string;
  status: string;
  crypto_symbol: string;
  network_code: string;
  crypto_amount: string;
  total_fiat_amount: string;
  fiat_currency: string;
  received_at: string | null;
  created_at: string;
  user_email: string;
}

/** Centre d'exécution : commandes au paiement confirmé prêtes pour l'envoi. */
export default function TransfersPage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<{ items: Item[] }>("/api/admin/queues?kind=transfers")
      .then((r) => setItems(r.items))
      .catch((e) => setError(e instanceof RequestError ? e.message : "Chargement impossible"));
  }, []);

  useEffect(load, [load]);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!items) return <LoadingBlock label="Chargement de la file d'exécution…" />;

  const filtered = items.filter(
    (i) =>
      i.reference.toLowerCase().includes(search.toLowerCase()) ||
      i.user_email.toLowerCase().includes(search.toLowerCase()),
  );

  const ready = filtered.filter((i) => i.status === "PAYMENT_RECEIVED");
  const inProgress = filtered.filter((i) =>
    ["CRYPTO_PROCESSING", "CRYPTO_BROADCAST", "BLOCKCHAIN_CONFIRMING"].includes(i.status),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Bitcoin size={26} className="text-accent-600" />
          <div>
            <h1 className="text-2xl font-black text-navy-900">Centre d&apos;exécution crypto</h1>
            <p className="text-sm text-slate-500">
              Paiements confirmés · {ready.length} à envoyer · {inProgress.length} en cours
            </p>
          </div>
        </div>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Rechercher…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <Alert kind="warning">
        Aucun envoi sans validation financière préalable. Après le transfert réel, enregistrez le
        TXID exact — il sera vérifié (unicité, réseau, destinataire, montant).
      </Alert>

      {/* Prêtes */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5 font-bold text-navy-900">
          Paiements confirmés — prêtes pour l&apos;envoi ({ready.length})
        </div>
        {ready.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">
            Aucune commande en attente d&apos;envoi ✓
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {ready.map((i) => (
              <li key={i.reference} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <Link href={`/admin/orders/${i.reference}`} className="font-mono text-sm font-bold text-accent-600 hover:underline">
                    {i.reference}
                  </Link>
                  <p className="text-xs text-slate-500">
                    {i.user_email} · confirmé le {fmtDate(i.received_at ?? i.created_at)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold">{fmtCrypto(i.crypto_amount, i.crypto_symbol)}</p>
                  <p className="text-xs text-slate-500">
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

      {/* En cours */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-3.5 font-bold text-navy-900">
          Transferts en cours de confirmation ({inProgress.length})
        </div>
        {inProgress.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">Aucun transfert en cours.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {inProgress.map((i) => (
              <li key={i.reference} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <Link href={`/admin/orders/${i.reference}`} className="font-mono text-sm font-bold text-accent-600 hover:underline">
                    {i.reference}
                  </Link>
                  <p className="text-xs text-slate-500">{i.user_email}</p>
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
