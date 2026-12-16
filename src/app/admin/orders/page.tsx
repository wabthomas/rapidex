"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Search, Download, ChevronLeft, ChevronRight } from "lucide-react";
import { api, fmtDate, fmtFiat, fmtCrypto, RequestError } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, Alert, Spinner } from "@/components/ui";
import type { OrderStatus } from "@/lib/domain/status";

interface Row {
  reference: string;
  status: OrderStatus;
  userEmail: string;
  userName: string | null;
  cryptoSymbol: string;
  networkCode: string;
  cryptoAmount: string;
  totalFiat: string;
  currency: string;
  createdAt: string;
}

const STATUSES: { id: string; label: string }[] = [
  { id: "ALL", label: "Tous" },
  { id: "PAYMENT_PENDING", label: "Attente paiement" },
  { id: "PAYMENT_SUBMITTED", label: "Justificatifs" },
  { id: "PAYMENT_UNDER_REVIEW", label: "Vérification" },
  { id: "PAYMENT_RECEIVED", label: "Confirmées" },
  { id: "CRYPTO_PROCESSING", label: "Préparation" },
  { id: "CRYPTO_BROADCAST", label: "Diffusées" },
  { id: "BLOCKCHAIN_CONFIRMING", label: "Confirmations" },
  { id: "COMPLETED", label: "Terminées" },
  { id: "REJECTED", label: "Rejetées" },
  { id: "DISPUTED", label: "Litiges" },
];

export default function AdminOrdersPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [status, setStatus] = useState("ALL");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(() => {
    setRows(null);
    api
      .get<{ rows: Row[]; total: number; pageSize: number }>(
        `/api/admin/orders?status=${status}&search=${encodeURIComponent(search)}&page=${page}&pageSize=${pageSize}`,
      )
      .then((r) => {
        setRows(r.rows);
        setTotal(r.total);
        setPageSize(r.pageSize);
      })
      .catch((e) => setError(e instanceof RequestError ? e.message : "Chargement impossible"));
  }, [status, search, page, pageSize]);

  useEffect(load, [load]);

  async function exportCsv() {
    setExporting(true);
    try {
      const csv = await api.get<string>(
        `/api/admin/orders/export?status=${status}&search=${encodeURIComponent(search)}`,
      );
      const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mg-exchange-commandes-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError("Export impossible");
    } finally {
      setExporting(false);
    }
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-50">Gestion des commandes</h1>
          <p className="text-sm text-slate-400">{total} commande(s)</p>
        </div>
        <button onClick={exportCsv} disabled={exporting} className="btn-secondary text-xs">
          {exporting ? <Spinner className="h-4 w-4" /> : <Download size={14} />} Export CSV
        </button>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(searchInput);
            setPage(1);
          }}
          className="relative flex-1"
        >
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="Rechercher par référence, wallet ou email…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </form>
        <div className="flex flex-wrap gap-1.5">
          {STATUSES.map((s) => (
            <button
              key={s.id}
              onClick={() => {
                setStatus(s.id);
                setPage(1);
              }}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                status === s.id ? "bg-navy-800 text-white" : "border border-slate-700 bg-slate-900 text-slate-400"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {!rows ? (
        <LoadingBlock />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-800/60 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-4 py-3">Référence</th>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Crypto</th>
                  <th className="px-4 py-3">Montant</th>
                  <th className="px-4 py-3">Opérateur*</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.reference} className="hover:bg-slate-800/60">
                    <td className="px-4 py-3">
                      <Link href={`/admin/orders/${r.reference}`} className="font-mono text-xs font-bold text-accent-600 hover:underline">
                        {r.reference}
                      </Link>
                    </td>
                    <td className="max-w-[180px] truncate px-4 py-3 text-slate-400">
                      {r.userName ?? r.userEmail}
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {r.cryptoSymbol}
                      <span className="block text-[10px] text-slate-500">{r.networkCode}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold">{fmtFiat(r.totalFiat, r.currency)}</span>
                      <span className="block text-[10px] text-slate-500">{fmtCrypto(r.cryptoAmount)}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400">MTN/Airtel*</td>
                    <td className="px-4 py-3 text-xs text-slate-400">{fmtDate(r.createdAt)}</td>
                    <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                    <td className="px-4 py-3 text-xs text-slate-500">—</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                      Aucune commande trouvée.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3 text-sm">
            <span className="text-slate-400">
              Page {page} / {pages} · {total} résultats
            </span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="btn-secondary px-3 py-1.5 text-xs">
                <ChevronLeft size={14} />
              </button>
              <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="btn-secondary px-3 py-1.5 text-xs">
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
