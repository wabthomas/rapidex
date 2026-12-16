"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Scale, Search } from "lucide-react";
import { api, fmtDate, fmtFiat, RequestError } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, Alert, Spinner, Toast } from "@/components/ui";

interface Dispute {
  id: string;
  reason: string;
  description: string;
  status: string;
  created_at: string;
  exchange_orders: { reference: string; total_fiat_amount: string; fiat_currency: string };
  users: { email: string };
}

interface Refund {
  id: string;
  reference: string;
  amount: string;
  currency: string;
  status: string;
  reason: string;
  momoReference: string | null;
  createdAt: string;
}

export default function AdminDisputesPage() {
  const [disputes, setDisputes] = useState<Dispute[] | null>(null);
  const [refunds, setRefunds] = useState<Refund[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Résolution
  const [openId, setOpenId] = useState<string | null>(null);
  const [resolution, setResolution] = useState("");
  const [outcome, setOutcome] = useState<"RESOLVED" | "REJECTED">("RESOLVED");
  // Exécution remboursement
  const [refundOpen, setRefundOpen] = useState<string | null>(null);
  const [momoRef, setMomoRef] = useState("");

  const load = useCallback(() => {
    Promise.all([
      api.get<{ items: Dispute[] }>("/api/admin/queues?kind=disputes"),
      api.get<{ items: Refund[] }>("/api/admin/refunds"),
    ])
      .then(([d, r]) => {
        setDisputes(d.items);
        setRefunds(r.items);
      })
      .catch((e) => setError(e instanceof RequestError ? e.message : "Chargement impossible"));
  }, []);

  useEffect(load, [load]);

  async function resolve(disputeId: string) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/admin/disputes/${disputeId}/resolve`, { resolution, outcome });
      setToast("Litige tracé et clôturé");
      setOpenId(null);
      setResolution("");
      load();
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "Résolution impossible");
    } finally {
      setBusy(false);
    }
  }

  async function executeRefund(refundId: string) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/admin/refunds/${refundId}/execute`, { momoReference: momoRef });
      setToast("Remboursement exécuté");
      setRefundOpen(null);
      setMomoRef("");
      load();
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "Exécution impossible");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Toast message={toast} onClose={() => setToast(null)} />
      <div className="flex items-center gap-3">
        <Scale size={26} className="text-accent-600" />
        <div>
          <h1 className="text-2xl font-black text-slate-50">Litiges &amp; remboursements</h1>
          <p className="text-sm text-slate-400">Procédure documentée, historique complet.</p>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {/* Litiges */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-800 px-5 py-3.5 font-bold text-slate-50">
          Litiges ouverts
        </div>
        {!disputes ? (
          <LoadingBlock />
        ) : disputes.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-400">Aucun litige ouvert ✓</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {disputes.map((d) => (
              <li key={d.id} className="px-5 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/orders/${d.exchange_orders.reference}`}
                        className="font-mono text-sm font-bold text-accent-600 hover:underline"
                      >
                        {d.exchange_orders.reference}
                      </Link>
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                        {d.status}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-slate-50">{d.reason}</p>
                    <p className="mt-0.5 text-xs text-slate-400">{d.description}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {d.users.email} · {fmtFiat(d.exchange_orders.total_fiat_amount, d.exchange_orders.fiat_currency)} · {fmtDate(d.created_at)}
                    </p>
                  </div>
                  <button
                    onClick={() => setOpenId(openId === d.id ? null : d.id)}
                    className="btn-secondary shrink-0 px-3 py-1.5 text-xs"
                  >
                    Traiter
                  </button>
                </div>
                {openId === d.id && (
                  <div className="mt-3 space-y-3 rounded-xl bg-slate-800/60 p-4">
                    <div className="flex gap-2">
                      <button
                        onClick={() => setOutcome("RESOLVED")}
                        className={`flex-1 rounded-lg border px-3 py-2 text-xs font-bold ${
                          outcome === "RESOLVED"
                            ? "border-emerald-400 bg-emerald-500/15 text-emerald-300"
                            : "border-slate-700 bg-slate-900 text-slate-400"
                        }`}
                      >
                        Résolu → reprise envoi
                      </button>
                      <button
                        onClick={() => setOutcome("REJECTED")}
                        className={`flex-1 rounded-lg border px-3 py-2 text-xs font-bold ${
                          outcome === "REJECTED"
                            ? "border-red-400 bg-red-500/15 text-red-300"
                            : "border-slate-700 bg-slate-900 text-slate-400"
                        }`}
                      >
                        Rejeté → remboursement
                      </button>
                    </div>
                    <textarea
                      className="input"
                      rows={3}
                      placeholder="Résolution documentée (obligatoire)…"
                      value={resolution}
                      onChange={(e) => setResolution(e.target.value)}
                    />
                    <button
                      disabled={busy || resolution.trim().length < 5}
                      onClick={() => resolve(d.id)}
                      className="btn-primary w-full"
                    >
                      {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Clôturer le litige
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Remboursements */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-800 px-5 py-3.5 font-bold text-slate-50">
          Remboursements
        </div>
        {!refunds ? (
          <LoadingBlock />
        ) : refunds.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-400">Aucun remboursement.</p>
        ) : (
          <ul className="divide-y divide-slate-800">
            {refunds.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="text-sm font-bold text-slate-50">
                    {r.reference} · {fmtFiat(r.amount, r.currency)}
                  </p>
                  <p className="text-xs text-slate-400">
                    {r.reason} · {fmtDate(r.createdAt)}
                    {r.momoReference ? ` · réf. ${r.momoReference}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className={`text-xs font-bold ${
                      r.status === "COMPLETED"
                        ? "text-emerald-600"
                        : r.status === "PENDING"
                          ? "text-orange-600"
                          : "text-slate-400"
                    }`}
                  >
                    {r.status}
                  </span>
                  {r.status === "PENDING" && (
                    <button
                      onClick={() => setRefundOpen(refundOpen === r.id ? null : r.id)}
                      className="btn-primary px-3 py-1.5 text-xs"
                    >
                      Exécuter
                    </button>
                  )}
                </div>
                {refundOpen === r.id && (
                  <div className="flex w-full gap-2">
                    <input
                      className="input flex-1"
                      placeholder="Référence Mobile Money du remboursement"
                      value={momoRef}
                      onChange={(e) => setMomoRef(e.target.value)}
                    />
                    <button
                      disabled={busy || momoRef.trim().length < 3}
                      onClick={() => executeRefund(r.id)}
                      className="btn-primary"
                    >
                      {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Confirmer
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
