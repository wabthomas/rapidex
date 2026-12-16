"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDownUp, TrendingUp } from "lucide-react";
import { api, fmtFiat } from "@/lib/api-client";
import { Alert, LoadingBlock, cn } from "@/components/ui";

interface MarketTick {
  symbol: string;
  name: string;
  decimals: number;
  rate: string;
  change24hPct: string | null;
  fiatCurrency: string;
}

type SortKey = "name" | "rate" | "change";

/** Écran Marchés : taux réels + variation 24 h dérivés de l'historique des taux. */
export default function MarketsPage() {
  const [markets, setMarkets] = useState<MarketTick[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("name");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  useEffect(() => {
    api
      .get<{ markets: MarketTick[] }>("/api/catalog")
      .then((d) => setMarkets(d.markets ?? []))
      .catch((e) => setError(e instanceof Error ? e.message : "Marchés indisponibles"));
    try {
      const raw = localStorage.getItem("mgx_favorites");
      if (raw) setFavorites(JSON.parse(raw));
    } catch {
      /* prefs absentes */
    }
  }, []);

  function toggleFavorite(symbol: string) {
    setFavorites((prev) => {
      const next = prev.includes(symbol) ? prev.filter((s) => s !== symbol) : [...prev, symbol];
      try {
        localStorage.setItem("mgx_favorites", JSON.stringify(next));
      } catch {
        /* stockage indisponible */
      }
      return next;
    });
  }

  const rows = useMemo(() => {
    const list = (markets ?? []).filter((m) => !onlyFavorites || favorites.includes(m.symbol));
    const sorted = [...list];
    if (sort === "name") sorted.sort((a, b) => a.symbol.localeCompare(b.symbol));
    if (sort === "rate") sorted.sort((a, b) => Number(b.rate) - Number(a.rate));
    if (sort === "change")
      sorted.sort(
        (a, b) => Number(b.change24hPct ?? -Infinity) - Number(a.change24hPct ?? -Infinity),
      );
    return sorted;
  }, [markets, sort, onlyFavorites, favorites]);

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-slate-50">Marchés</h1>
          <p className="text-sm text-slate-400">Taux en direct · variation sur 24 h</p>
        </div>
        <TrendingUp className="text-accent-400" size={28} aria-hidden />
      </header>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setOnlyFavorites(false)}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm font-semibold transition",
            !onlyFavorites ? "bg-accent-600 text-white" : "border border-slate-700 text-slate-400",
          )}
        >
          Tous
        </button>
        <button
          type="button"
          onClick={() => setOnlyFavorites(true)}
          className={cn(
            "rounded-full px-4 py-1.5 text-sm font-semibold transition",
            onlyFavorites ? "bg-accent-600 text-white" : "border border-slate-700 text-slate-400",
          )}
        >
          Favoris ★
        </button>
        <div className="ml-auto flex items-center gap-1 text-xs text-slate-500">
          <ArrowDownUp size={14} aria-hidden />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-300"
            aria-label="Trier les marchés"
          >
            <option value="name">Nom</option>
            <option value="rate">Prix</option>
            <option value="change">Variation 24 h</option>
          </select>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}
      {!markets && !error && <LoadingBlock label="Chargement des marchés…" />}

      {markets && (
        <div className="card overflow-hidden">
          <div className="grid grid-cols-[1fr_auto_auto] gap-2 border-b border-slate-800 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Nom</span>
            <span className="text-right">Dernier prix</span>
            <span className="w-24 text-right">Var. 24 h</span>
          </div>
          {rows.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-slate-400">
              Aucun marché dans cette sélection.
            </p>
          )}
          {rows.map((m) => {
            const pct = m.change24hPct === null ? null : Number(m.change24hPct);
            const fav = favorites.includes(m.symbol);
            return (
              <div
                key={m.symbol}
                className="grid grid-cols-[1fr_auto_auto] items-center gap-2 border-b border-slate-800/60 px-4 py-3 last:border-0 hover:bg-slate-800/40"
              >
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => toggleFavorite(m.symbol)}
                    className={cn(
                      "text-lg transition",
                      fav ? "text-amber-400" : "text-slate-600 hover:text-amber-400",
                    )}
                    aria-label={fav ? "Retirer des favoris" : "Ajouter aux favoris"}
                  >
                    ★
                  </button>
                  <div>
                    <p className="font-bold text-slate-100">{m.symbol}</p>
                    <p className="text-xs text-slate-500">{m.name}</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-mono text-sm font-bold tabular-nums text-slate-100">
                    {fmtFiat(m.rate, m.fiatCurrency)}
                  </p>
                </div>
                <div className="flex w-24 justify-end gap-2">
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
                  <Link
                    href={`/buy?crypto=${m.symbol}`}
                    className="rounded-lg bg-accent-600/15 px-2 py-1 text-xs font-bold text-accent-300 hover:bg-accent-600/30"
                  >
                    Trader
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
