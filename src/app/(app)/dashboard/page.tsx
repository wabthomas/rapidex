"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, CheckCircle2, Wallet } from "lucide-react";
import { api, fmtDate, fmtFiat, fmtCrypto } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, Alert } from "@/components/ui";
import { STATUS_LABELS, type OrderStatus } from "@/lib/domain/status";

interface OrderRow {
  reference: string;
  status: OrderStatus;
  crypto_symbol: string;
  network_code: string;
  crypto_amount: string;
  total_fiat_amount: string;
  fiat_currency: string;
  created_at: string;
}

interface Me {
  user: { full_name: string | null; email: string };
  profile: { preferred_currency: string } | null;
}

export default function DashboardPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<Me>("/api/me"),
      api.get<{ rows: OrderRow[] }>("/api/orders?pageSize=10"),
    ])
      .then(([m, o]) => {
        setMe(m);
        setOrders(o.rows);
      })
      .catch((e) => setError(e.message ?? "Chargement impossible"));
  }, []);

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!orders || !me) return <LoadingBlock label="Chargement de votre espace…" />;

  const active = orders.filter((o) =>
    ["PAYMENT_PENDING", "PAYMENT_SUBMITTED", "PAYMENT_UNDER_REVIEW", "PAYMENT_RECEIVED", "CRYPTO_PROCESSING", "CRYPTO_BROADCAST", "BLOCKCHAIN_CONFIRMING"].includes(o.status),
  );
  const done = orders.filter((o) => o.status === "COMPLETED");
  const latest = orders[0];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-navy-900">
          Bonjour, {me.user.full_name?.split(" ")[0] ?? "client"} 👋
        </h1>
        <p className="text-sm text-slate-500">Voici l&apos;état de votre activité.</p>
      </div>

      {/* Cartes de stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card p-4">
          <Wallet size={18} className="text-accent-600" />
          <p className="mt-2 text-2xl font-black text-navy-900">{active.length}</p>
          <p className="text-xs text-slate-500">Commandes actives</p>
        </div>
        <div className="card p-4">
          <CheckCircle2 size={18} className="text-emerald-600" />
          <p className="mt-2 text-2xl font-black text-navy-900">{done.length}</p>
          <p className="text-xs text-slate-500">Terminées</p>
        </div>
        <div className="card p-4">
          <Clock size={18} className="text-orange-500" />
          <p className="mt-2 text-2xl font-black text-navy-900">{orders.length}</p>
          <p className="text-xs text-slate-500">Total commandes</p>
        </div>
        <div className="card flex flex-col items-start justify-center p-4">
          <Link href="/buy" className="btn-accent w-full justify-center text-xs">
            + Nouvelle commande
          </Link>
        </div>
      </div>

      {/* Action requise */}
      {latest && latest.status === "PAYMENT_PENDING" && (
        <div className="flex flex-col gap-3 rounded-2xl border border-orange-200 bg-orange-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-bold text-orange-900">Paiement en attente</p>
            <p className="text-sm text-orange-800">
              Commande {latest.reference} — payez avant l&apos;échéance pour continuer.
            </p>
          </div>
          <Link href={`/orders/${latest.reference}`} className="btn-primary shrink-0">
            Voir les instructions <ArrowRight size={16} />
          </Link>
        </div>
      )}

      {/* Dernières commandes */}
      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="font-bold text-navy-900">Dernières commandes</h2>
          <Link href="/transactions" className="text-sm font-medium text-accent-600 hover:underline">
            Tout voir
          </Link>
        </div>
        {orders.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-slate-500">Aucune commande pour le moment.</p>
            <Link href="/buy" className="btn-primary mt-4 inline-flex">
              Acheter des cryptomonnaies
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {orders.slice(0, 6).map((o) => (
              <li key={o.reference}>
                <Link
                  href={`/orders/${o.reference}`}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-navy-900">{o.reference}</p>
                    <p className="truncate text-xs text-slate-500">
                      {fmtCrypto(o.crypto_amount, o.crypto_symbol)} · {fmtFiat(o.total_fiat_amount, o.fiat_currency)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge status={o.status} />
                    <span className="text-[11px] text-slate-400">{fmtDate(o.created_at)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-center text-xs text-slate-400">
        Statut actuel : {latest ? STATUS_LABELS[latest.status] : "—"}
      </p>
    </div>
  );
}
