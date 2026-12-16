"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, fmtDate, fmtFiat } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, StatCard } from "@/components/ui";
import type { OrderStatus } from "@/lib/domain/status";

interface Dashboard {
  totalOrders: number;
  awaitingPayment: number;
  paymentsDeclared: number;
  paymentsConfirmed: number;
  cryptosSent: number;
  completed: number;
  rejected: number;
  volumeProcessed: number;
  commissionsGenerated: number;
  verificationQueue: number;
  openDisputes: number;
  pendingKyc: number;
  recentOrders: {
    reference: string;
    status: OrderStatus;
    total: string;
    currency: string;
    createdAt: string;
    email: string;
    symbol: string;
  }[];
}

export default function AdminDashboardPage() {
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<Dashboard>("/api/admin/dashboard").then(setDash).catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="text-red-600">{error}</p>;
  if (!dash) return <LoadingBlock label="Chargement du tableau de bord…" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-50">Tableau de bord</h1>
          <p className="text-sm text-slate-400">Vue d&apos;ensemble des opérations MG-Exchange.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/admin/verification" className="btn-accent text-xs">
            File de vérification ({dash.verificationQueue})
          </Link>
          <Link href="/admin/transfers" className="btn-primary text-xs">
            Exécution crypto
          </Link>
        </div>
      </div>

      {/* Files d'attente urgentes */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Link href="/admin/verification" className="card border-orange-200 bg-orange-500/15 p-4 hover:shadow">
          <p className="text-xs font-bold uppercase text-orange-300">À vérifier</p>
          <p className="mt-1 text-3xl font-black text-orange-300">{dash.verificationQueue}</p>
        </Link>
        <Link href="/admin/transfers" className="card border-cyan-200 bg-cyan-500/15 p-4 hover:shadow">
          <p className="text-xs font-bold uppercase text-cyan-300">En attente d&apos;envoi</p>
          <p className="mt-1 text-3xl font-black text-cyan-300">
            {dash.paymentsConfirmed + dash.cryptosSent - dash.completed > 0
              ? dash.paymentsConfirmed + dash.cryptosSent - dash.completed
              : 0}
          </p>
        </Link>
        <Link href="/admin/disputes" className="card border-rose-200 bg-rose-500/15 p-4 hover:shadow">
          <p className="text-xs font-bold uppercase text-rose-700">Litiges ouverts</p>
          <p className="mt-1 text-3xl font-black text-rose-300">{dash.openDisputes}</p>
        </Link>
        <Link href="/admin/kyc" className="card border-violet-200 bg-violet-50/60 p-4 hover:shadow">
          <p className="text-xs font-bold uppercase text-violet-300">KYC en attente</p>
          <p className="mt-1 text-3xl font-black text-violet-300">{dash.pendingKyc}</p>
        </Link>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Commandes totales" value={dash.totalOrders} />
        <StatCard label="En attente de paiement" value={dash.awaitingPayment} tone="warning" />
        <StatCard label="Paiements confirmés" value={dash.paymentsConfirmed} tone="success" />
        <StatCard label="Cryptos envoyées" value={dash.cryptosSent} tone="accent" />
        <StatCard label="Transactions terminées" value={dash.completed} tone="success" />
        <StatCard label="Rejetées" value={dash.rejected} tone="danger" />
        <StatCard
          label="Volume traité"
          value={fmtFiat(dash.volumeProcessed, "RWF")}
          hint="Paiements confirmés + envois"
        />
        <StatCard label="Commissions" value={fmtFiat(dash.commissionsGenerated, "RWF")} tone="success" />
      </div>

      {/* Dernières commandes */}
      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="font-bold text-slate-50">Dernières commandes</h2>
          <Link href="/admin/orders" className="text-sm font-medium text-accent-600 hover:underline">
            Tout voir
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-800/60 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-5 py-2.5">Référence</th>
                <th className="px-5 py-2.5">Client</th>
                <th className="px-5 py-2.5">Montant</th>
                <th className="px-5 py-2.5">Statut</th>
                <th className="px-5 py-2.5">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {dash.recentOrders.map((o) => (
                <tr key={o.reference} className="hover:bg-slate-800/60">
                  <td className="px-5 py-3">
                    <Link href={`/admin/orders/${o.reference}`} className="font-mono font-bold text-accent-600 hover:underline">
                      {o.reference}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-slate-400">{o.email}</td>
                  <td className="px-5 py-3 font-medium">
                    {fmtFiat(o.total, o.currency)} <span className="text-xs text-slate-500">({o.symbol})</span>
                  </td>
                  <td className="px-5 py-3"><StatusBadge status={o.status} /></td>
                  <td className="px-5 py-3 text-xs text-slate-400">{fmtDate(o.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
