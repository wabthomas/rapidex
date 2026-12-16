"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownUp, RefreshCw, TrendingUp, WifiOff } from "lucide-react";
import { api, fmtFiat } from "@/lib/api-client";
import { Alert, LoadingBlock, cn } from "@/components/ui";
import { CryptoIcon } from "@/components/crypto-icon";

interface CatalogMarket {
  symbol: string;
  name: string;
  decimals: number;
  rate: string;
  change24hPct: string | null;
  fiatCurrency: string;
}

interface LiveTicker {
  priceUsd: number;
  changePct: number | null;
  quoteVolumeUsd: number | null;
}

interface DisplayMarket extends CatalogMarket {
  price: number;
  change: number | null;
  priceUsd: number | null;
  volumeUsd: number | null;
  spark: number[] | null;
}

type SortKey = "name" | "rate" | "change";
type WsStatus = "connecting" | "live" | "offline";

/** Paires Binance pour chaque crypto du catalogue (USDT = USD/RWF). */
const PAIRS: Record<string, string> = {
  BTC: "BTCUSDT",
  ETH: "ETHUSDT",
  USDC: "USDCUSDT",
  SOL: "SOLUSDT",
  TRX: "TRXUSDT",
};

const SYMBOLS_BY_PAIR: Record<string, string> = {
  BTCUSDT: "BTC",
  ETHUSDT: "ETH",
  USDCUSDT: "USDC",
  SOLUSDT: "SOL",
  TRXUSDT: "TRX",
};

const BINANCE_REST = "https://api.binance.com";
const FX_URL = "https://open.er-api.com/v6/latest/USD";
const REST_REFRESH_MS = 15_000;
const FX_REFRESH_MS = 120_000;
const SPARKLINE_REFRESH_MS = 5 * 60_000;
const WS_RECONNECT_MS = 5_000;

function fmtUsd(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: value < 1 ? 4 : 2,
  }).format(value);
}

function fmtCompactUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

/** Mini-courbe 24 h (clôtures horaires Binance). */
function Sparkline({ data, positive }: { data: number[]; positive: boolean }) {
  if (!data || data.length < 2) {
    return <div className="h-8 w-16 shrink-0" aria-hidden />;
  }
  const width = 64;
  const height = 32;
  const pad = 3;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * width;
      const y = height - pad - ((v - min) / range) * (height - 2 * pad);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="h-8 w-16 shrink-0"
      aria-hidden
    >
      <polyline
        points={points}
        fill="none"
        stroke={positive ? "#34d399" : "#fb7185"}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Écran Marchés : prix en direct (Binance REST + WebSocket), taux USD→RWF
 * live (open.er-api.com), variation 24 h, volume et mini-courbes.
 */
export default function MarketsPage() {
  const [markets, setMarkets] = useState<CatalogMarket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("name");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [tickers, setTickers] = useState<Record<string, LiveTicker>>({});
  const tickersRef = useRef<Record<string, LiveTicker>>({});
  const [usdRwf, setUsdRwf] = useState<number | null>(null);
  const [sparklines, setSparklines] = useState<Record<string, number[]>>({});
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const [flash, setFlash] = useState<Record<string, { dir: "up" | "down"; n: number }>>({});
  const [refreshing, setRefreshing] = useState(false);

  const applyTickers = useCallback((updates: Record<string, LiveTicker>) => {
    const prev = tickersRef.current;
    const next = { ...prev };
    const changed: Record<string, "up" | "down"> = {};
    for (const [symbol, tick] of Object.entries(updates)) {
      if (!Number.isFinite(tick.priceUsd)) continue;
      const old = prev[symbol]?.priceUsd;
      if (old !== undefined && tick.priceUsd !== old) {
        changed[symbol] = tick.priceUsd > old ? "up" : "down";
      }
      next[symbol] = tick;
    }
    tickersRef.current = next;
    setTickers(next);
    setLastUpdate(Date.now());
    if (Object.keys(changed).length > 0) {
      setFlash((prevFlash) => {
        const nf = { ...prevFlash };
        for (const [symbol, dir] of Object.entries(changed)) {
          nf[symbol] = { dir, n: (prevFlash[symbol]?.n ?? 0) + 1 };
        }
        return nf;
      });
    }
  }, []);

  const loadCatalog = useCallback(() => {
    setRefreshing(true);
    api
      .get<{ markets: CatalogMarket[] }>("/api/catalog")
      .then((d) => {
        setMarkets(d.markets ?? []);
        setError(null);
        setUsdRwf((prev) => {
          if (prev !== null) return prev;
          const usdt = (d.markets ?? []).find((m) => m.symbol === "USDT");
          const value = usdt ? Number(usdt.rate) : NaN;
          return Number.isFinite(value) && value > 0 ? value : null;
        });
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Marchés indisponibles"))
      .finally(() => setRefreshing(false));
  }, []);

  const fetchTickers = useCallback(async () => {
    try {
      const pairs = Object.values(PAIRS);
      const res = await fetch(
        `${BINANCE_REST}/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(pairs))}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const data: unknown = await res.json();
      if (!Array.isArray(data)) return;
      const updates: Record<string, LiveTicker> = {};
      for (const raw of data as {
        symbol?: string;
        lastPrice?: string;
        priceChangePercent?: string;
        quoteVolume?: string;
      }[]) {
        const symbol = raw.symbol ? SYMBOLS_BY_PAIR[raw.symbol] : undefined;
        if (!symbol) continue;
        const priceUsd = Number(raw.lastPrice);
        if (!Number.isFinite(priceUsd)) continue;
        const changePct = Number(raw.priceChangePercent);
        const quoteVolumeUsd = Number(raw.quoteVolume);
        updates[symbol] = {
          priceUsd,
          changePct: Number.isFinite(changePct) ? changePct : null,
          quoteVolumeUsd: Number.isFinite(quoteVolumeUsd) ? quoteVolumeUsd : null,
        };
      }
      if (Object.keys(updates).length > 0) applyTickers(updates);
    } catch {
      /* silencieux : repli sur les taux du catalogue */
    }
  }, [applyTickers]);

  const loadSparklines = useCallback(async () => {
    try {
      const results = await Promise.all(
        Object.entries(PAIRS).map(async ([symbol, pair]) => {
          try {
            const res = await fetch(
              `${BINANCE_REST}/api/v3/klines?symbol=${pair}&interval=1h&limit=24`,
              { cache: "no-store" },
            );
            if (!res.ok) return null;
            const rows: unknown = await res.json();
            if (!Array.isArray(rows)) return null;
            const closes = (rows as unknown[][])
              .map((row) => Number(row[4]))
              .filter((n) => Number.isFinite(n));
            return closes.length > 1 ? ([symbol, closes] as const) : null;
          } catch {
            return null;
          }
        }),
      );
      const next: Record<string, number[]> = {};
      for (const entry of results) {
        if (entry) next[entry[0]] = entry[1];
      }
      if (Object.keys(next).length > 0) {
        setSparklines((prev) => ({ ...prev, ...next }));
      }
    } catch {
      /* silencieux : pas de mini-courbes */
    }
  }, []);

  // Catalogue (noms, symboles, réseaux) + favoris locaux
  useEffect(() => {
    loadCatalog();
    try {
      const raw = localStorage.getItem("mgx_favorites");
      if (raw) setFavorites(JSON.parse(raw));
    } catch {
      /* prefs absentes */
    }
  }, [loadCatalog]);

  // Taux de change USD → RWF en direct (repli : taux USDT du catalogue)
  useEffect(() => {
    let cancelled = false;
    async function loadFx() {
      try {
        const res = await fetch(FX_URL, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { rates?: Record<string, unknown> };
        const rwf = Number(data.rates?.RWF);
        if (!cancelled && Number.isFinite(rwf) && rwf > 0) setUsdRwf(rwf);
      } catch {
        /* repli sur le catalogue */
      }
    }
    void loadFx();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadFx();
    }, FX_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, []);

  // Tickers REST (filet de sécurité + premier chargement)
  useEffect(() => {
    void fetchTickers();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchTickers();
    }, REST_REFRESH_MS);
    return () => window.clearInterval(t);
  }, [fetchTickers]);

  // Flux WebSocket Binance : mises à jour ~1 s (comme Binance / Trust Wallet)
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      setWsStatus("connecting");
      const streams = Object.values(PAIRS)
        .map((pair) => `${pair.toLowerCase()}@ticker`)
        .join("/");
      try {
        ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
      } catch {
        setWsStatus("offline");
        reconnectTimer = window.setTimeout(connect, WS_RECONNECT_MS);
        return;
      }
      ws.onopen = () => {
        if (!closed) setWsStatus("live");
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            data?: { s?: string; c?: string; P?: string; q?: string };
          };
          const d = msg.data;
          if (!d?.s) return;
          const symbol = SYMBOLS_BY_PAIR[d.s];
          if (!symbol) return;
          const priceUsd = Number(d.c);
          if (!Number.isFinite(priceUsd)) return;
          const changePct = Number(d.P);
          const quoteVolumeUsd = Number(d.q);
          applyTickers({
            [symbol]: {
              priceUsd,
              changePct: Number.isFinite(changePct) ? changePct : null,
              quoteVolumeUsd: Number.isFinite(quoteVolumeUsd) ? quoteVolumeUsd : null,
            },
          });
        } catch {
          /* message ignoré */
        }
      };
      ws.onclose = () => {
        if (closed) return;
        setWsStatus("offline");
        reconnectTimer = window.setTimeout(connect, WS_RECONNECT_MS);
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    };
  }, [applyTickers]);

  // Mini-courbes 24 h
  useEffect(() => {
    void loadSparklines();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadSparklines();
    }, SPARKLINE_REFRESH_MS);
    return () => window.clearInterval(t);
  }, [loadSparklines]);

  function refreshAll() {
    loadCatalog();
    void fetchTickers();
    void loadSparklines();
  }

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

  const rows = useMemo<DisplayMarket[]>(() => {
    const list = (markets ?? [])
      .filter((m) => !onlyFavorites || favorites.includes(m.symbol))
      .map((m) => {
        const tick = tickers[m.symbol];
        let price = Number(m.rate);
        let change = m.change24hPct === null ? null : Number(m.change24hPct);
        let priceUsd: number | null = null;

        if (m.symbol === "USDT" && usdRwf) {
          // 1 USDT ≈ 1 USD : prix = taux USD→RWF en direct
          price = usdRwf;
          priceUsd = 1;
          change = null;
        } else if (tick && usdRwf) {
          price = tick.priceUsd * usdRwf;
          priceUsd = tick.priceUsd;
          change = tick.changePct;
        } else if (tick) {
          priceUsd = tick.priceUsd;
          change = tick.changePct;
        }

        return {
          ...m,
          price,
          change,
          priceUsd,
          volumeUsd: tick?.quoteVolumeUsd ?? null,
          spark: sparklines[m.symbol] ?? null,
        };
      });

    if (sort === "name") list.sort((a, b) => a.symbol.localeCompare(b.symbol));
    if (sort === "rate") list.sort((a, b) => b.price - a.price);
    if (sort === "change")
      list.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
    return list;
  }, [markets, tickers, usdRwf, sparklines, sort, onlyFavorites, favorites]);

  const lastLabel = lastUpdate
    ? new Date(lastUpdate).toLocaleTimeString("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;
  const live = wsStatus === "live";
  const statusText = live
    ? `Live Binance${lastLabel ? ` · ${lastLabel}` : ""}`
    : lastUpdate
      ? `Actu auto${lastLabel ? ` · ${lastLabel}` : ""}`
      : "Connexion…";

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-400">Prix en direct Binance · variation sur 24 h</p>
        <div className="flex shrink-0 items-center gap-2">
          <span
            title={
              live
                ? `Flux Binance connecté${lastLabel ? ` · dernière mise à jour ${lastLabel}` : ""}`
                : "Connexion au flux Binance en cours (repli : actualisation toutes les 15 s)"
            }
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold",
              live
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-orange-500/40 bg-orange-500/10 text-orange-300",
            )}
          >
            {live ? (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            ) : (
              <WifiOff size={11} aria-hidden />
            )}
            {statusText}
          </span>
          <button
            type="button"
            onClick={refreshAll}
            disabled={refreshing}
            aria-label="Rafraîchir les marchés"
            className="rounded-full border border-slate-700 bg-slate-900 p-2 text-slate-400 transition hover:border-accent-500 hover:text-accent-300 disabled:opacity-50"
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          </button>
          <TrendingUp className="hidden text-accent-400 sm:block" size={28} aria-hidden />
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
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
          <div className="grid grid-cols-[minmax(0,1fr)_64px_auto] items-center gap-3 border-b border-slate-800 px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Actif</span>
            <span className="text-center">24 h</span>
            <span className="text-right">Dernier prix</span>
          </div>
          {rows.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-slate-400">
              Aucun marché dans cette sélection.
            </p>
          )}
          {rows.map((m) => {
            const pct = m.change;
            const fav = favorites.includes(m.symbol);
            const positive = (pct ?? 0) >= 0;
            const flashInfo = flash[m.symbol];
            return (
              <div
                key={m.symbol}
                className="grid grid-cols-[minmax(0,1fr)_64px_auto] items-center gap-3 border-b border-slate-800/60 px-4 py-3 last:border-0 hover:bg-slate-800/40"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => toggleFavorite(m.symbol)}
                    className={cn(
                      "text-base transition",
                      fav ? "text-amber-400" : "text-slate-600 hover:text-amber-400",
                    )}
                    aria-label={fav ? "Retirer des favoris" : "Ajouter aux favoris"}
                  >
                    ★
                  </button>
                  <CryptoIcon symbol={m.symbol} size={32} />
                  <div className="min-w-0">
                    <p className="font-bold text-slate-100">{m.symbol}</p>
                    <p className="truncate text-[11px] text-slate-500">
                      {m.name}
                      {m.volumeUsd !== null ? ` · Vol ${fmtCompactUsd(m.volumeUsd)}` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex justify-center">
                  <Sparkline data={m.spark ?? []} positive={positive} />
                </div>

                <div className="text-right">
                  <p
                    key={`${m.symbol}-${flashInfo?.n ?? 0}`}
                    className={cn(
                      "rounded px-1 font-mono text-sm font-bold tabular-nums text-slate-100",
                      flashInfo?.dir === "up" ? "flash-up" : flashInfo?.dir === "down" ? "flash-down" : "",
                    )}
                  >
                    {fmtFiat(m.price, m.fiatCurrency)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {m.priceUsd !== null ? fmtUsd(m.priceUsd) : "—"}
                  </p>
                  <p
                    className={cn(
                      "mt-0.5 text-xs font-bold tabular-nums",
                      pct === null
                        ? "text-slate-500"
                        : pct >= 0
                          ? "text-emerald-300"
                          : "text-red-300",
                    )}
                  >
                    {pct === null ? "—" : `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`}
                  </p>
                  <Link
                    href={`/buy?crypto=${m.symbol}`}
                    className="mt-1 inline-block text-[11px] font-bold text-accent-300 hover:underline"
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
