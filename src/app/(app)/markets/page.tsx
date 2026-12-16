"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDownUp, RefreshCw, TrendingUp } from "lucide-react";
import { api, fmtFiat } from "@/lib/api-client";
import { Alert, LoadingBlock, cn } from "@/components/ui";
import { CryptoIcon } from "@/components/crypto-icon";

interface MarketTick {
  symbol: string;
  name: string;
  decimals: number;
  rate: string;
  change24hPct: string | null;
  fiatCurrency: string;
}

type SortKey = "name" | "rate" | "change";

const REFRESH_MS = 20_000;

/** Écran Marchés : taux réels + variation 24 h dérivés de l'historique des taux. */
export default function MarketsPage() {
  const [markets, setMarkets] = useState<MarketTick[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("name");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  // Fraîcheur des taux (indicateur Live)
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadMarkets = useCallback(() => {
    setRefreshing(true);
    api
      .get<{ markets: MarketTick[]; syncedAt: string | null; sources: string[] }>(
        "/api/catalog",
      )
      .then((d) => {
        setMarkets(d.markets ?? []);
        setSyncedAt(d.syncedAt ?? null);
        setSources(d.sources ?? []);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Marchés indisponibles"))
      .finally(() => setRefreshing(false));
  }, []);

  useEffect(() => {
    loadMarkets();
    try {
      const raw = localStorage.getItem("mgx_favorites");
      if (raw) setFavorites(JSON.parse(raw));
    } catch {
      /* prefs absentes */
    }
  }, [loadMarkets]);

  // Auto-refresh « temps réel » : re-téléchargement toutes les20 s
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") loadMarkets();
    }, REFRESH_MS);
    return () => clearInterval(t);
  }, [loadMarkets]);

  const live = sources.includes("BINANCE");
  const syncedLabel = syncedAt
    ? new Date(syncedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
    : null;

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
        <div className="flex items-center gap-2">
          {/* Indicateur de fraîcheur (docs/ui-mockups §8) */}
          <span
            title={
              syncedLabel
                ? `Dernière synchronisation à ${syncedLabel}`
                : "Aucune synchronisation récente"
            }
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              live && syncedLabel
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : syncedLabel
                  ? "border-orange-500/40 bg-orange-500/10 text-orange-300"
                  : "border-slate-700 bg-slate-900 text-slate-400"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                live && syncedLabel ? "animate-pulse bg-emerald-400" : syncedLabel ? "bg-orange-400" : "bg-slate-500"
              }`}
            />
            {live && syncedLabel
              ? `Live · MAJ ${syncedLabel}`
              : syncedLabel
                ? `Taux manuels · ${syncedLabel}`
                : "Taux non synchronisés"}
          </span>
          <button
            onClick={loadMarkets}
            disabled={refreshing}
            aria-label="Rafraîchir les marchés"
            className="rounded-full border border-slate-700 bg-slate-900 p-2 text-slate-400 transition hover:border-accent-500 hover:text-accent-300 disabled:opacity-50"
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          </button>
          <TrendingUp className="hidden text-accent-400 sm:block" size={28} aria-hidden />
        </div>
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
                  <CryptoIcon symbol={m.symbol} size={30} />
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
