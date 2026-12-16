"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, fmtDate, fmtCrypto, fmtFiat } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, Alert } from "@/components/ui";
import type { OrderStatus } from "@/lib/domain/status";

interface Row {
  reference: string;
  status: OrderStatus;
  crypto_symbol: string;
  network_code: string;
  crypto_amount: string;
  total_fiat_amount: string;
  fiat_currency: string;
  created_at: string;
}

const FILTERS: { id: string; label: string }[] = [
  { id: "ALL", label: "Toutes" },
  { id: "PAYMENT_PENDING", label: "En attente" },
  { id: "PAYMENT_SUBMITTED", label: "Déposées" },
  { id: "PAYMENT_UNDER_REVIEW", label: "En vérification" },
  { id: "PAYMENT_RECEIVED", label: "Confirmées" },
  { id: "COMPLETED", label: "Terminées" },
  { id: "REJECTED", label: "Rejetées" },
];

export default function TransactionsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState("ALL");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRows(null);
    api
      .get<{ rows: Row[] }>(`/api/orders?status=${filter}&pageSize=50`)
      .then((r) => setRows(r.rows))
      .catch((e) => setError(e.message ?? "Chargement impossible"));
  }, [filter]);

  if (error) return <Alert kind="error">{error}</Alert>;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-black text-slate-50">Historique des transactions</h1>
        <p className="text-sm text-slate-400">Toutes vos commandes et leur état d&apos;avancement.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              filter === f.id
                ? "bg-navy-800 text-white"
                : "border border-slate-700 bg-slate-900 text-slate-400 hover:border-slate-600"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {!rows ? (
        <LoadingBlock />
      ) : rows.length === 0 ? (
        <div className="card px-5 py-12 text-center">
          <p className="text-sm text-slate-400">Aucune transaction dans cette catégorie.</p>
          <Link href="/buy" className="btn-primary mt-4 inline-flex">
            Créer une commande
          </Link>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-slate-800">
            {rows.map((o) => (
              <li key={o.reference}>
                <Link
                  href={`/orders/${o.reference}`}
                  className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-slate-800/60"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-50">{o.reference}</p>
                    <p className="text-xs text-slate-400">
                      {fmtCrypto(o.crypto_amount, o.crypto_symbol)} · réseau {o.network_code}
                    </p>
                    <p className="text-xs font-medium text-slate-300">
                      {fmtFiat(o.total_fiat_amount, o.fiat_currency)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <StatusBadge status={o.status} />
                    <span className="text-[11px] text-slate-500">{fmtDate(o.created_at)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
