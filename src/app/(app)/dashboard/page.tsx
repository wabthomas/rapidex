"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowDownToLine,
  ArrowUpFromLine,
  Clock,
  CheckCircle2,
  Wallet,
  ListOrdered,
} from "lucide-react";
import { api, fmtDate, fmtFiat, fmtCrypto } from "@/lib/api-client";
import { LoadingBlock, StatusBadge, Alert, cn } from "@/components/ui";
import { CryptoIcon } from "@/components/crypto-icon";
import { STATUS_LABELS, type OrderStatus } from "@/lib/domain/status";
import { useLiveQuotes } from "@/lib/use-live-quotes";

interface OrderRow {
  reference: string;
  status: OrderStatus;
  side: string;
  crypto_symbol: string;
  network_code: string;
  crypto_amount: string;
  total_fiat_amount: string;
  fiat_currency: string;
  created_at: string;
  completed_at: string | null;
}

interface MarketTick {
  symbol: string;
  name: string;
  rate: string;
  change24hPct: string | null;
  fiatCurrency: string;
}

interface Me {
  user: { full_name: string | null; email: string };
  profile: { preferred_currency: string } | null;
}

const QUICK_ACTIONS = [
  { href: "/buy", label: "Acheter", icon: ArrowDownToLine, accent: true },
  { href: "/buy?side=SELL", label: "Vendre", icon: ArrowUpFromLine, accent: false },
  { href: "/transactions", label: "Historique", icon: ListOrdered, accent: false },
  { href: "/portfolio", label: "Portfolio", icon: Wallet, accent: false },
];

export default function DashboardPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [orders, setOrders] = useState<OrderRow[] | null>(null);
  const [markets, setMarkets] = useState<MarketTick[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<Me>("/api/me"),
      api.get<{ rows: OrderRow[] }>("/api/orders?pageSize=10"),
      api.get<{ markets: MarketTick[] }>("/api/catalog").catch(() => ({ markets: [] })),
    ])
      .then(([m, o, c]) => {
        setMe(m);
        setOrders(o.rows);
        setMarkets(c.markets ?? []);
      })
      .catch((e) => setError(e.message ?? "Chargement impossible"));
  }, []);

  // Mini-marchés : cours en direct Binance (WebSocket) + USD→RWF live
  const displayMarkets = (markets ?? []).slice(0, 4);
  const { quotes, usdRwf } = useLiveQuotes(displayMarkets.map((m) => m.symbol));

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!orders || !me) return <LoadingBlock label="Chargement de votre espace…" />;

  const active = orders.filter((o) =>
    [
      "PAYMENT_PENDING",
      "PAYMENT_SUBMITTED",
      "PAYMENT_UNDER_REVIEW",
      "PAYMENT_RECEIVED",
      "CRYPTO_PROCESSING",
      "CRYPTO_BROADCAST",
      "BLOCKCHAIN_CONFIRMING",
    ].includes(o.status),
  );
  const done = orders.filter((o) => o.status === "COMPLETED" && o.side === "BUY");
  const totalBought = done.reduce((acc, o) => acc + Number(o.total_fiat_amount), 0);
  const fiat = done[0]?.fiat_currency ?? "RWF";
  const latest = orders[0];
  const pending = orders.find((o) => o.status === "PAYMENT_PENDING");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-slate-50">
          Bonjour, {me.user.full_name?.split(" ")[0] ?? "client"} 👋
        </h1>
        <p className="text-sm text-slate-400">Voici l&apos;état de votre activité.</p>
      </div>

      {/* Valeur totale + actions rapides */}
      <div className="card p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-500">
              Valeur des achats
            </p>
            <p className="mt-1 text-3xl font-black tabular-nums text-slate-50">
              {fmtFiat(totalBought.toFixed(2), fiat)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {done.length} achat(s) terminé(s) ·{" "}
              <Link href="/portfolio" className="text-accent-400 hover:underline">
                voir le portfolio
              </Link>
            </p>
          </div>
          <span className="rounded-xl bg-accent-500/10 p-3 text-accent-400">
            <Wallet size={22} aria-hidden />
          </span>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-2">
          {QUICK_ACTIONS.map(({ href, label, icon: Icon, accent }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-center text-xs font-semibold transition",
                accent
                  ? "border-accent-500/40 bg-accent-500/10 text-accent-300 hover:bg-accent-500/20"
                  : "border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700",
              )}
            >
              <Icon size={18} aria-hidden />
              {label}
            </Link>
          ))}
        </div>
      </div>

      {/* Cartes de stats */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card p-4">
          <Wallet size={18} className="text-accent-500" />
          <p className="mt-2 text-2xl font-black text-slate-50">{active.length}</p>
          <p className="text-xs text-slate-400">Commandes actives</p>
        </div>
        <div className="card p-4">
          <CheckCircle2 size={18} className="text-emerald-500" />
          <p className="mt-2 text-2xl font-black text-slate-50">{done.length}</p>
          <p className="text-xs text-slate-400">Terminées</p>
        </div>
        <div className="card p-4">
          <Clock size={18} className="text-orange-400" />
          <p className="mt-2 text-2xl font-black text-slate-50">{orders.length}</p>
          <p className="text-xs text-slate-400">Total commandes</p>
        </div>
      </div>

      {/* Action requise */}
      {pending && (
        <div className="flex flex-col gap-3 rounded-2xl border border-orange-500/30 bg-orange-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-bold text-orange-200">
              {pending.side === "SELL" ? "Dépôt crypto en attente" : "Paiement en attente"}
            </p>
            <p className="text-sm text-orange-300">
              {pending.reference} —{" "}
              {pending.side === "SELL"
                ? "envoyez la crypto à l'adresse de dépôt."
                : "payez avant l'échéance pour continuer."}
            </p>
          </div>
          <Link href={`/orders/${pending.reference}`} className="btn-primary shrink-0">
            Voir les instructions <ArrowRight size={16} />
          </Link>
        </div>
      )}

      {/* Mini marchés */}
      {markets.length > 0 && (
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
            <h2 className="font-bold text-slate-50">Marchés</h2>
            <Link href="/markets" className="text-sm font-medium text-accent-400 hover:underline">
              Tout voir
            </Link>
          </div>
          <ul className="divide-y divide-slate-800/70">
            {displayMarkets.map((m) => {
              const q = quotes[m.symbol];
              const liveRate = q && usdRwf ? q.priceUsd * usdRwf : null;
              const rate = liveRate !== null ? liveRate : Number(m.rate);
              const pct =
                q && liveRate !== null
                  ? q.changePct
                  : m.change24hPct === null
                    ? null
                    : Number(m.change24hPct);
              return (
                <li key={m.symbol} className="flex items-center justify-between px-5 py-3">
                  <div className="flex items-center gap-3">
                    <CryptoIcon symbol={m.symbol} size={32} />
                    <div>
                      <p className="text-sm font-bold text-slate-100">{m.symbol}</p>
                      <p className="text-xs text-slate-500">{m.name}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-100">
                      {fmtFiat(rate, m.fiatCurrency)}
                    </span>
                    <span
                      className={cn(
                        "rounded-lg px-2 py-1 text-xs font-bold tabular-nums",
                        pct === null
                          ? "bg-slate-700/60 text-slate-400"
                          : pct >= 0
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-red-500/15 text-red-300",
                      )}
                    >
                      {pct === null ? "—" : `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Dernières commandes */}
      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="font-bold text-slate-50">Dernières commandes</h2>
          <Link href="/transactions" className="text-sm font-medium text-accent-400 hover:underline">
            Tout voir
          </Link>
        </div>
        {orders.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-slate-400">Aucune commande pour le moment.</p>
            <Link href="/buy" className="btn-primary mt-4 inline-flex">
              Acheter des cryptomonnaies
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-slate-800">
            {orders.slice(0, 6).map((o) => (
              <li key={o.reference}>
                <Link
                  href={`/orders/${o.reference}`}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-800/50"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-50">
                      {o.reference}
                      <span className="ml-2 text-[10px] font-bold text-slate-500">
                        {o.side === "SELL" ? "vente" : "achat"}
                      </span>
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      {fmtCrypto(o.crypto_amount, o.crypto_symbol)} ·{" "}
                      {fmtFiat(o.total_fiat_amount, o.fiat_currency)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge status={o.status} />
                    <span className="text-[11px] text-slate-500">{fmtDate(o.created_at)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-center text-xs text-slate-600">
        Statut actuel : {latest ? STATUS_LABELS[latest.status] : "—"}
      </p>
    </div>
  );
}
