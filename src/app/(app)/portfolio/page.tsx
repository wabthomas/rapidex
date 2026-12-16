"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { api, fmtCrypto, fmtDate, fmtFiat } from "@/lib/api-client";
import { StatusBadge, Alert, LoadingBlock } from "@/components/ui";

interface OrderRow {
  reference: string;
  status: string;
  side: string;
  crypto_symbol: string;
  network_code: string;
  crypto_amount: string;
  crypto_received: string;
  total_fiat_amount: string;
  fiat_currency: string;
  created_at: string;
  completed_at: string | null;
}

interface Holding {
  symbol: string;
  cryptoAmount: number;
  fiatSpent: number;
  currency: string;
  orders: number;
}

/**
 * Portfolio — dérivé des commandes (aucun solde custodial en MVP) :
 * valeur achetée, allocation par actif, détail des commandes.
 */
export default function PortfolioPage() {
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ rows: OrderRow[] }>("/api/orders?page=1")
      .then((d) => setOrders(d.rows ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : "Chargement impossible"));
  }, []);

  const { holdings, totalFiat, currency, completed } = useMemo(() => {
    const rows = orders ?? [];
    const buys = rows.filter((o) => o.side === "BUY");
    const done = buys.filter((o) => o.status === "COMPLETED");
    const map = new Map<string, Holding>();
    let total = 0;
    let cur = "RWF";
    for (const o of done) {
      cur = o.fiat_currency;
      const h = map.get(o.crypto_symbol) ?? {
        symbol: o.crypto_symbol,
        cryptoAmount: 0,
        fiatSpent: 0,
        currency: o.fiat_currency,
        orders: 0,
      };
      h.cryptoAmount += Number(o.crypto_received);
      h.fiatSpent += Number(o.total_fiat_amount);
      h.orders += 1;
      map.set(o.crypto_symbol, h);
      total += Number(o.total_fiat_amount);
    }
    return {
      holdings: [...map.values()].sort((a, b) => b.fiatSpent - a.fiatSpent),
      totalFiat: total,
      currency: cur,
      completed: done.length,
    };
  }, [orders]);

  const max = Math.max(...holdings.map((h) => h.fiatSpent), 1);
  const colors = ["bg-accent-500", "bg-orange-400", "bg-violet-400", "bg-emerald-400", "bg-slate-500"];

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!orders) return <LoadingBlock label="Chargement du portfolio…" />;

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-black text-slate-50">Portfolio</h1>
        <p className="text-sm text-slate-400">
          Vue dérivée de vos commandes terminées — pas de garde de fonds (non custodial)
        </p>
      </header>

      <div className="card p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Valeur achetée (terminée)
        </p>
        <p className="mt-1 text-3xl font-black tabular-nums text-slate-50">
          {fmtFiat(String(totalFiat), currency)}
        </p>
        <p className="mt-1 text-xs text-slate-500">{completed} commande(s) achetée(s)</p>

        {holdings.length > 0 && (
          <>
            <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-800">
              {holdings.map((h, i) => (
                <div
                  key={h.symbol}
                  className={colors[i % colors.length]}
                  style={{ width: `${(h.fiatSpent / max) * 100}%` }}
                  title={`${h.symbol} — ${Math.round((h.fiatSpent / max) * 100)}%`}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
              {holdings.map((h, i) => (
                <span key={h.symbol} className="inline-flex items-center gap-1.5">
                  <span className={`h-2.5 w-2.5 rounded-full ${colors[i % colors.length]}`} />
                  {h.symbol} · {Math.round((h.fiatSpent / max) * 100)}%
                </span>
              ))}
            </div>
          </>
        )}
      </div>

      {holdings.length === 0 ? (
        <div className="card p-8 text-center">
          <Wallet className="mx-auto text-slate-600" size={36} aria-hidden />
          <p className="mt-3 font-semibold text-slate-200">Aucun achat terminé</p>
          <p className="mt-1 text-sm text-slate-400">
            Vos crypto achetées apparaîtront ici après confirmation du paiement.
          </p>
          <Link href="/buy" className="btn-primary mt-4 inline-flex">
            Acheter de la crypto
          </Link>
        </div>
      ) : (
        <div className="card divide-y divide-slate-800">
          {holdings.map((h) => (
            <div key={h.symbol} className="flex items-center justify-between px-4 py-3.5">
              <div>
                <p className="font-bold text-slate-100">{h.symbol}</p>
                <p className="text-xs text-slate-500">
                  {h.orders} commande(s) · {fmtDate(new Date().toISOString())}
                </p>
              </div>
              <div className="text-right">
                <p className="font-mono text-sm font-bold tabular-nums text-slate-100">
                  {fmtCrypto(h.cryptoAmount, h.symbol)}
                </p>
                <p className="text-xs tabular-nums text-slate-400">
                  {fmtFiat(h.fiatSpent.toFixed(2), h.currency)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="border-b border-slate-800 px-4 py-3 text-sm font-bold text-slate-200">
          Historique (toutes commandes)
        </div>
        <div className="divide-y divide-slate-800/70">
          {orders.slice(0, 20).map((o) => (
            <Link
              key={o.reference}
              href={`/orders/${o.reference}`}
              className="flex items-center justify-between px-4 py-3 hover:bg-slate-800/40"
            >
              <div>
                <p className="font-mono text-xs font-bold text-accent-300">{o.reference}</p>
                <p className="text-xs text-slate-500">
                  {o.side === "SELL" ? "Vente" : "Achat"} · {fmtDate(o.created_at)}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-300">
                  {fmtCrypto(o.crypto_received, o.crypto_symbol)}
                </span>
                <StatusBadge status={o.status} />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
