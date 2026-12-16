"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, Search } from "lucide-react";
import { api, fmtDate, fmtFiat } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, Alert } from "@/components/ui";
import type { OrderStatus } from "@/lib/domain/status";

interface Item {
  reference: string;
  status: OrderStatus;
  total: string;
  currency: string;
  createdAt: string;
  email: string;
  name: string | null;
  symbol: string;
  network: string;
}

/**
 * Centre de vérification : file d'attente des justificatifs déposés.
 * Le détail (image originale, comparaison des montants, décisions)
 * se trouve dans le dossier de la commande.
 */
export default function VerificationQueuePage() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<{ items: Item[] }>("/api/admin/queues?kind=verification")
      .then((r) => setItems(r.items))
      .catch((e) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!items) return <LoadingBlock label="Chargement de la file…" />;

  const filtered = items.filter(
    (i) =>
      i.reference.toLowerCase().includes(search.toLowerCase()) ||
      i.email.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ShieldCheck size={26} className="text-accent-600" />
          <div>
            <h1 className="text-2xl font-black text-slate-50">Centre de vérification</h1>
            <p className="text-sm text-slate-400">
              {items.length} justificatif(s) en attente · contrôle documentaire puis financier
            </p>
          </div>
        </div>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="Rechercher réf. ou client…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <Alert kind="info">
        Rappel : une capture d&apos;écran ne constitue jamais une confirmation de paiement.
        Validez uniquement après vérification de la réception réelle des fonds sur le compte
        Mobile Money bénéficiaire.
      </Alert>

      {filtered.length === 0 ? (
        <div className="card px-5 py-12 text-center text-sm text-slate-400">
          Aucun dossier en attente — la file est vide ✓
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-800/60 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-5 py-3">Référence</th>
                  <th className="px-5 py-3">Client</th>
                  <th className="px-5 py-3">Montant attendu</th>
                  <th className="px-5 py-3">Crypto</th>
                  <th className="px-5 py-3">Statut</th>
                  <th className="px-5 py-3">Déposée le</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filtered.map((i) => (
                  <tr key={i.reference} className="hover:bg-slate-800/60">
                    <td className="px-5 py-3 font-mono font-bold text-slate-50">{i.reference}</td>
                    <td className="px-5 py-3">
                      <p className="text-slate-300">{i.name ?? i.email}</p>
                      <p className="text-xs text-slate-500">{i.email}</p>
                    </td>
                    <td className="px-5 py-3 font-semibold">{fmtFiat(i.total, i.currency)}</td>
                    <td className="px-5 py-3 text-slate-400">
                      {i.symbol} <span className="text-xs text-slate-500">/ {i.network}</span>
                    </td>
                    <td className="px-5 py-3"><StatusBadge status={i.status} /></td>
                    <td className="px-5 py-3 text-xs text-slate-400">{fmtDate(i.createdAt)}</td>
                    <td className="px-5 py-3 text-right">
                      <Link href={`/admin/orders/${i.reference}`} className="btn-accent px-3 py-1.5 text-xs">
                        Examiner
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
