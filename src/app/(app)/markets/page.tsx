"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDownUp, RefreshCw, Search, X } from "lucide-react";
import { api } from "@/lib/api-client";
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

interface TickerRow {
  symbol?: string;
  lastPrice?: string;
  priceChangePercent?: string;
  quoteVolume?: string;
}

interface LiveTicker {
  priceUsd: number;
  changePct: number | null;
  volumeUsd: number | null;
}

interface UniverseMarket {
  symbol: string;
  pair: string;
  name: string;
  logoUrl: string | null;
  supported: boolean;
  fiatCurrency: string;
  fallbackRate: number | null;
  fallbackChange: number | null;
}

interface DisplayRow extends UniverseMarket {
  price: number;
  priceUsd: number | null;
  change: number | null;
  volumeUsd: number | null;
  spark: number[] | null;
}

type SortKey = "volume" | "name" | "rate" | "change";

/** Paires Binance pour les cryptos du catalogue. */
const PAIR_BY_SYMBOL: Record<string, string> = {
  BTC: "BTCUSDT",
  ETH: "ETHUSDT",
  USDC: "USDCUSDT",
  SOL: "SOLUSDT",
  TRX: "TRXUSDT",
};

const BINANCE_REST = "https://api.binance.com";
const BINANCE_SYMBOLS_URL =
  "https://www.binance.com/bapi/composite/v1/public/marketing/symbol/list";
const FX_URL = "https://open.er-api.com/v6/latest/USD";
const TOP_MARKETS = 150;
const PAGE_SIZE = 30;
const FALLBACK_REFRESH_MS = 15_000;
const FLASH_FLUSH_MS = 600;
const WS_RECONNECT_MS = 5_000;

function fmtUsd(value: number): string {
  const digits = value >= 1 ? 2 : value >= 0.01 ? 4 : 8;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(value);
}

function fmtRwfPrice(value: number, currency: string): string {
  if (!Number.isFinite(value)) return "—";
  const digits = value >= 100 ? 2 : value >= 1 ? 4 : 8;
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: digits }).format(value)} ${currency}`;
}

function fmtCompactUsd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (haystack[j] === needle[i]) i += 1;
  }
  return i === needle.length;
}

/** Pertinence d'un marché pour une recherche (0 = non retenu). */
function marketSearchScore(
  market: { symbol: string; name: string; pair: string },
  query: string,
): number {
  const tokens = query.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return 0;
  const symbol = normalizeSearch(market.symbol);
  const name = normalizeSearch(market.name);
  const pair = normalizeSearch(market.pair);
  const haystack = `${symbol} ${name} ${pair}`;
  if (!tokens.every((token) => haystack.includes(token))) return 0;
  const compact = tokens.join("");
  if (symbol === query) return 1000;
  if (symbol.startsWith(compact)) return 900;
  if (name.startsWith(query)) return 800;
  if (symbol.includes(compact)) return 700;
  if (name.includes(query)) return 650;
  if (isSubsequence(compact, symbol)) return 550;
  if (isSubsequence(compact, name)) return 450;
  return 100;
}

/** Mini-courbe 24 h (clôtures horaires Binance). */
function Sparkline({ data, positive }: { data: number[]; positive: boolean }) {
  if (!data || data.length < 2) {
    return <div className="h-6 w-14 shrink-0" aria-hidden />;
  }
  const width = 56;
  const height = 24;
  const pad = 2;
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
      className="h-6 w-14 shrink-0"
      aria-hidden
    >
      <polyline
        points={points}
        fill="none"
        stroke={positive ? "#34d399" : "#fb7185"}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Écran Marchés : plus de 100 marchés Binance (USDT) en chargement continu,
 * prix en direct (WebSocket miniTicker, repli REST), FX USD→RWF live,
 * variation 24 h, volume, mini-courbes et recherche.
 */
export default function MarketsPage() {
  const [universe, setUniverse] = useState<UniverseMarket[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tickers, setTickers] = useState<Record<string, LiveTicker>>({});
  const [usdRwf, setUsdRwf] = useState<number | null>(null);
  const [sparklines, setSparklines] = useState<Record<string, number[]>>({});
  const [flash, setFlash] = useState<Record<string, { dir: "up" | "down"; n: number }>>({});
  const [sort, setSort] = useState<SortKey>("volume");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const normalizedQuery = normalizeSearch(deferredQuery.trim());

  const liveRef = useRef<Record<string, LiveTicker>>({});
  const shownRef = useRef<Record<string, LiveTicker>>({});
  const dirtyRef = useRef(false);
  const wsStatusRef = useRef<"connecting" | "live" | "offline">("connecting");
  const sparkRequestedRef = useRef<Set<string>>(new Set());
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const applyLive = useCallback((updates: Record<string, LiveTicker>) => {
    const live = liveRef.current;
    let changed = false;
    for (const [symbol, tick] of Object.entries(updates)) {
      live[symbol] = tick;
      changed = true;
    }
    if (changed) dirtyRef.current = true;
  }, []);

  /** Chargements initiaux : catalogue (6 actifs) + tous les tickers Binance. */
  const loadAll = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const [catalogData, tickersRes, logosRes] = await Promise.all([
        api.get<{ markets: CatalogMarket[] }>("/api/catalog").catch(() => ({ markets: [] })),
        fetch(`${BINANCE_REST}/api/v3/ticker/24hr`, { cache: "no-store" }).catch(() => null),
        fetch(BINANCE_SYMBOLS_URL, { cache: "no-store" }).catch(() => null),
      ]);
      let rawTickers: TickerRow[] = [];
      if (tickersRes && tickersRes.ok) {
        try {
          const json: unknown = await tickersRes.json();
          if (Array.isArray(json)) rawTickers = json as TickerRow[];
        } catch {
          /* ignoré */
        }
      }
      const catalog = catalogData.markets ?? [];
      const catalogBySymbol = new Map(catalog.map((m) => [m.symbol, m]));
      const initialTickers: Record<string, LiveTicker> = {};

      // Logos officiels + noms complets fournis par la liste symboles Binance
      const logoByPair = new Map<string, { logo: string; name: string | null }>();
      if (logosRes && logosRes.ok) {
        try {
          const json: unknown = await logosRes.json();
          const rows = (json as { data?: unknown } | null)?.data;
          if (Array.isArray(rows)) {
            for (const raw of rows as {
              symbol?: string;
              logo?: string;
              fullName?: string;
              name?: string;
            }[]) {
              if (raw.symbol && raw.logo) {
                logoByPair.set(raw.symbol, {
                  logo: raw.logo,
                  name: raw.fullName ?? raw.name ?? null,
                });
              }
            }
          }
        } catch {
          /* logos indisponibles : repli sur les icônes locales / lettres */
        }
      }

      const usdtRows = rawTickers
        .filter((r) => r.symbol && r.symbol.endsWith("USDT"))
        .map((r) => ({ ...r, volume: Number(r.quoteVolume) }))
        .filter((r) => Number.isFinite(r.volume) && r.volume > 0)
        .sort((a, b) => b.volume - a.volume)
        .slice(0, TOP_MARKETS);

      const universe: UniverseMarket[] = [];
      const seen = new Set<string>();
      const addRow = (row: UniverseMarket) => {
        if (seen.has(row.symbol)) return;
        seen.add(row.symbol);
        universe.push(row);
      };

      // USDT (cours = USD→RWF) toujours en tête du classement « Volume ».
      const usdtCatalog = catalogBySymbol.get("USDT");
      const usdtFallback = usdtCatalog ? Number(usdtCatalog.rate) : NaN;
      addRow({
        symbol: "USDT",
        pair: "",
        name: usdtCatalog?.name ?? "Tether USD",
        logoUrl: null,
        supported: Boolean(usdtCatalog),
        fiatCurrency: usdtCatalog?.fiatCurrency ?? "RWF",
        fallbackRate: Number.isFinite(usdtFallback) ? usdtFallback : null,
        fallbackChange:
          usdtCatalog?.change24hPct != null ? Number(usdtCatalog.change24hPct) : null,
      });
      initialTickers["USDT"] = { priceUsd: 1, changePct: null, volumeUsd: null };

      // Top marchés Binance USDT par volume.
      for (const r of usdtRows) {
        const pair = r.symbol ?? "";
        const symbol = pair.slice(0, -4);
        if (!symbol) continue;
        const catalogInfo = catalogBySymbol.get(symbol);
        const logoMeta = logoByPair.get(pair);
        const priceUsd = Number(r.lastPrice);
        const changePct = Number(r.priceChangePercent);
        const volumeUsd = Number(r.quoteVolume);
        if (Number.isFinite(priceUsd)) {
          initialTickers[symbol] = {
            priceUsd,
            changePct: Number.isFinite(changePct) ? changePct : null,
            volumeUsd: Number.isFinite(volumeUsd) ? volumeUsd : null,
          };
        }
        addRow({
          symbol,
          pair,
          name: catalogInfo?.name ?? logoMeta?.name ?? symbol,
          logoUrl: logoMeta?.logo ?? null,
          supported: Boolean(catalogInfo),
          fiatCurrency: catalogInfo?.fiatCurrency ?? "RWF",
          fallbackRate: catalogInfo ? Number(catalogInfo.rate) : null,
          fallbackChange:
            catalogInfo?.change24hPct != null ? Number(catalogInfo.change24hPct) : null,
        });
      }

      // Cryptos du catalogue absentes du top (ex. Binance indisponible).
      for (const c of catalog) {
        if (seen.has(c.symbol)) continue;
        const pair = PAIR_BY_SYMBOL[c.symbol];
        if (!pair) continue;
        const logoMeta = logoByPair.get(pair);
        addRow({
          symbol: c.symbol,
          pair,
          name: c.name,
          logoUrl: logoMeta?.logo ?? null,
          supported: true,
          fiatCurrency: c.fiatCurrency,
          fallbackRate: Number.isFinite(Number(c.rate)) ? Number(c.rate) : null,
          fallbackChange: c.change24hPct != null ? Number(c.change24hPct) : null,
        });
        if (c.symbol === "USDT") {
          initialTickers["USDT"] = { priceUsd: 1, changePct: null, volumeUsd: null };
        }
      }

      // Repli FX : taux USDT du catalogue si le live n'est pas encore arrivé.
      const usdtRate = usdtCatalog ? Number(usdtCatalog.rate) : NaN;
      if (Number.isFinite(usdtRate) && usdtRate > 0) {
        setUsdRwf((prev) => prev ?? usdtRate);
      }

      liveRef.current = initialTickers;
      shownRef.current = initialTickers;
      dirtyRef.current = false;
      setTickers(initialTickers);
      setUniverse(universe);
      setVisibleCount(PAGE_SIZE);
      if (universe.length === 0) {
        setError("Marchés indisponibles pour le moment");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Marchés indisponibles");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    try {
      const raw = localStorage.getItem("mgx_favorites");
      if (raw) setFavorites(JSON.parse(raw));
    } catch {
      /* prefs absentes */
    }
  }, [loadAll]);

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
        /* repli catalogue */
      }
    }
    void loadFx();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadFx();
    }, 120_000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, []);

  // Paires live (WebSocket + repli REST)
  const pairEntries = useMemo(
    () =>
      (universe ?? [])
        .filter((u) => u.pair)
        .map((u) => ({ symbol: u.symbol, pair: u.pair })),
    [universe],
  );

  // Flux WebSocket Binance (miniTicker ~1 s par paire)
  useEffect(() => {
    if (pairEntries.length === 0) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let reconnectTimer: number | null = null;
    const streams = pairEntries
      .map(({ pair }) => `${pair.toLowerCase()}@miniTicker`)
      .join("/");

    const connect = () => {
      if (closed) return;
      wsStatusRef.current = "connecting";
      try {
        ws = new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
      } catch {
        wsStatusRef.current = "offline";
        reconnectTimer = window.setTimeout(connect, WS_RECONNECT_MS);
        return;
      }
      ws.onopen = () => {
        if (!closed) wsStatusRef.current = "live";
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            data?: { s?: string; c?: string; o?: string; q?: string };
          };
          const d = msg.data;
          if (!d?.s) return;
          const symbol = d.s.endsWith("USDT") ? d.s.slice(0, -4) : null;
          if (!symbol) return;
          const priceUsd = Number(d.c);
          if (!Number.isFinite(priceUsd)) return;
          const open = Number(d.o);
          const changePct = Number.isFinite(open) && open > 0 ? ((priceUsd - open) / open) * 100 : null;
          const volumeUsd = Number(d.q);
          applyLive({
            [symbol]: {
              priceUsd,
              changePct,
              volumeUsd: Number.isFinite(volumeUsd) ? volumeUsd : null,
            },
          });
        } catch {
          /* message ignoré */
        }
      };
      ws.onclose = () => {
        if (closed) return;
        wsStatusRef.current = "offline";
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
  }, [pairEntries, applyLive]);

  // Repli REST si le WebSocket n'est pas connecté
  useEffect(() => {
    if (pairEntries.length === 0) return;
    let cancelled = false;
    const pairToSymbol = new Map(pairEntries.map(({ pair, symbol }) => [pair, symbol]));

    async function poll() {
      if (wsStatusRef.current === "live" || document.visibilityState !== "visible") return;
      try {
        const symbols = pairEntries.map(({ pair }) => pair);
        const res = await fetch(
          `${BINANCE_REST}/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(symbols))}`,
          { cache: "no-store" },
        );
        if (!res.ok || cancelled) return;
        const data: unknown = await res.json();
        if (!Array.isArray(data)) return;
        const updates: Record<string, LiveTicker> = {};
        for (const raw of data as TickerRow[]) {
          const symbol = raw.symbol ? pairToSymbol.get(raw.symbol) : undefined;
          if (!symbol) continue;
          const priceUsd = Number(raw.lastPrice);
          if (!Number.isFinite(priceUsd)) continue;
          const changePct = Number(raw.priceChangePercent);
          const volumeUsd = Number(raw.quoteVolume);
          updates[symbol] = {
            priceUsd,
            changePct: Number.isFinite(changePct) ? changePct : null,
            volumeUsd: Number.isFinite(volumeUsd) ? volumeUsd : null,
          };
        }
        if (Object.keys(updates).length > 0) applyLive(updates);
      } catch {
        /* ignoré */
      }
    }

    const t = window.setInterval(() => void poll(), FALLBACK_REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [pairEntries, applyLive]);

  // Vidage groupé des mises à jour live (~1,6 fois par seconde)
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      const next = { ...liveRef.current };
      const prev = shownRef.current;
      const flashes: Record<string, "up" | "down"> = {};
      for (const [symbol, tick] of Object.entries(next)) {
        const old = prev[symbol]?.priceUsd;
        if (old !== undefined && tick.priceUsd !== old) {
          flashes[symbol] = tick.priceUsd > old ? "up" : "down";
        }
      }
      if (Object.keys(flashes).length > 0) {
        setFlash((prevFlash) => {
          const nf = { ...prevFlash };
          for (const [symbol, dir] of Object.entries(flashes)) {
            nf[symbol] = { dir, n: (prevFlash[symbol]?.n ?? 0) + 1 };
          }
          return nf;
        });
      }
      shownRef.current = next;
      setTickers(next);
    }, FLASH_FLUSH_MS);
    return () => window.clearInterval(t);
  }, []);

  // Mini-courbes 24 h, chargées en arrière-plan par lots de 6
  const loadSparklines = useCallback(async (entries: { symbol: string; pair: string }[]) => {
    const pending = entries.filter(
      ({ symbol, pair }) => pair && !sparkRequestedRef.current.has(symbol),
    );
    if (pending.length === 0) return;
    pending.forEach(({ symbol }) => sparkRequestedRef.current.add(symbol));
    for (let i = 0; i < pending.length; i += 6) {
      const batch = pending.slice(i, i + 6);
      const results = await Promise.all(
        batch.map(async ({ symbol, pair }) => {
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
    }
  }, []);

  useEffect(() => {
    if (!universe || universe.length === 0) return;
    void loadSparklines(
      universe.filter((u) => u.pair).map(({ symbol, pair }) => ({ symbol, pair })),
    );
  }, [universe, loadSparklines]);

  // Recherche / filtres → on revient au premier lot
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    setActiveSuggestion(0);
  }, [deferredQuery, onlyFavorites, sort]);

  const enriched = useMemo<DisplayRow[]>(() => {
    return (universe ?? []).map((m) => {
        const tick = tickers[m.symbol];
        let priceUsd: number | null = tick?.priceUsd ?? null;
        let change: number | null = tick?.changePct ?? m.fallbackChange;
        if (priceUsd === null && m.fallbackRate !== null && usdRwf) {
          priceUsd = m.fallbackRate / usdRwf;
        }
        let price = m.fallbackRate ?? 0;
        if (usdRwf && priceUsd !== null) price = priceUsd * usdRwf;
        return {
          ...m,
          price,
          priceUsd,
          change,
          volumeUsd: tick?.volumeUsd ?? null,
          spark: sparklines[m.symbol] ?? null,
        };
      });
  }, [universe, tickers, usdRwf, sparklines]);

  const searched = useMemo<DisplayRow[]>(() => {
    if (!normalizedQuery) return enriched;
    const scored: { row: DisplayRow; score: number }[] = [];
    for (const row of enriched) {
      const score = marketSearchScore(row, normalizedQuery);
      if (score > 0) scored.push({ row, score });
    }
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        (b.row.volumeUsd ?? -1) - (a.row.volumeUsd ?? -1),
    );
    return scored.map((entry) => entry.row);
  }, [enriched, normalizedQuery]);

  const suggestions = useMemo(
    () => (normalizedQuery ? searched.slice(0, 8) : []),
    [searched, normalizedQuery],
  );

  const rows = useMemo<DisplayRow[]>(() => {
    const list = searched.filter((m) => !onlyFavorites || favorites.includes(m.symbol));
    // Avec une recherche : classement par pertinence ; sinon par critère choisi.
    if (!normalizedQuery) {
      // « volume » = classement initial par volume (universe déjà trié)
      if (sort === "name") list.sort((a, b) => a.symbol.localeCompare(b.symbol));
      if (sort === "rate") list.sort((a, b) => b.price - a.price);
      if (sort === "change")
        list.sort((a, b) => (b.change ?? -Infinity) - (a.change ?? -Infinity));
    }
    return list;
  }, [searched, sort, onlyFavorites, favorites, normalizedQuery]);

  // Chargement continu : sentinelle en bas de liste
  const hasMore = visibleCount < rows.length;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((count) => Math.min(count + PAGE_SIZE, rows.length));
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, rows.length, visibleCount]);

  const visibleRows = rows.slice(0, visibleCount);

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

  function refreshAll() {
    if (refreshing) return;
    sparkRequestedRef.current = new Set();
    void loadAll();
  }

  function selectSuggestion(market: DisplayRow) {
    setQuery(market.symbol);
    setSearchFocused(false);
    setActiveSuggestion(0);
  }

  function onSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setSearchFocused(false);
      return;
    }
    if (suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveSuggestion((index) => (index + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveSuggestion((index) => (index - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = suggestions[activeSuggestion] ?? suggestions[0];
      if (pick) selectSuggestion(pick);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
            aria-hidden
          />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveSuggestion(0);
              setSearchFocused(true);
            }}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onKeyDown={onSearchKeyDown}
            placeholder="Rechercher un actif (BTC, Bitcoin…)"
            className="input"
            style={{ paddingLeft: 36, paddingRight: 36 }}
            aria-label="Rechercher un marché"
            autoComplete="off"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Effacer la recherche"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-500 hover:text-slate-200"
            >
              <X size={14} />
            </button>
          )}
          {searchFocused && normalizedQuery.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
              {suggestions.length === 0 ? (
                <p className="px-3 py-3 text-xs text-slate-400">
                  Aucun actif trouvé pour « {query.trim()} »
                </p>
              ) : (
                suggestions.map((m, index) => (
                  <button
                    key={m.symbol}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectSuggestion(m)}
                    onMouseEnter={() => setActiveSuggestion(index)}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2 text-left transition",
                      index === activeSuggestion
                        ? "bg-slate-800"
                        : "hover:bg-slate-800/60",
                    )}
                  >
                    <CryptoIcon symbol={m.symbol} src={m.logoUrl} size={24} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-100">
                        {m.symbol}
                      </span>
                      <span className="block truncate text-[10px] text-slate-500">
                        {m.name}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-xs font-bold tabular-nums text-slate-200">
                        {fmtRwfPrice(m.price, m.fiatCurrency)}
                      </span>
                      {m.change !== null && (
                        <span
                          className={cn(
                            "block text-[10px] font-semibold tabular-nums",
                            m.change >= 0 ? "text-emerald-300" : "text-red-300",
                          )}
                        >
                          {m.change >= 0 ? "+" : ""}
                          {m.change.toFixed(2)}%
                        </span>
                      )}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={refreshAll}
          disabled={refreshing}
          aria-label="Rafraîchir les marchés"
          className="rounded-full border border-slate-700 bg-slate-900 p-2.5 text-slate-400 transition hover:border-accent-500 hover:text-accent-300 disabled:opacity-50"
        >
          <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setOnlyFavorites(false)}
          className={cn(
            "rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
            !onlyFavorites ? "bg-accent-600 text-white" : "border border-slate-700 text-slate-400",
          )}
        >
          Tous
        </button>
        <button
          type="button"
          onClick={() => setOnlyFavorites(true)}
          className={cn(
            "rounded-full px-3.5 py-1.5 text-xs font-semibold transition",
            onlyFavorites ? "bg-accent-600 text-white" : "border border-slate-700 text-slate-400",
          )}
        >
          Favoris ★
        </button>
        <div className="ml-auto flex items-center gap-1 text-xs text-slate-500">
          <ArrowDownUp size={13} aria-hidden />
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-slate-300"
            aria-label="Trier les marchés"
          >
            <option value="volume">Volume</option>
            <option value="name">Nom</option>
            <option value="rate">Prix</option>
            <option value="change">Variation 24 h</option>
          </select>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}
      {!universe && !error && <LoadingBlock label="Chargement des marchés…" />}

      {universe && (
        <div className="card overflow-hidden">
          <div className="grid grid-cols-[minmax(0,1fr)_56px_auto] items-center gap-3 border-b border-slate-800 px-3 py-2 text-xs font-medium text-slate-500">
            <span>Actif</span>
            <span />
            <span className="text-right">Dernier prix</span>
          </div>
          {rows.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-slate-400">
              Aucun marché dans cette sélection.
            </p>
          )}
          {visibleRows.map((m) => {
            const pct = m.change;
            const fav = favorites.includes(m.symbol);
            const flashInfo = flash[m.symbol];
            const sub = [
              m.name !== m.symbol ? m.name : null,
              m.volumeUsd !== null ? `Vol ${fmtCompactUsd(m.volumeUsd)}` : null,
            ]
              .filter(Boolean)
              .join(" · ");
            const identity = (
              <>
                <CryptoIcon symbol={m.symbol} src={m.logoUrl} size={26} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-100">{m.symbol}</p>
                  <p className="truncate text-[10px] text-slate-500">{sub || "—"}</p>
                </div>
              </>
            );
            return (
              <div
                key={m.symbol}
                className="grid grid-cols-[minmax(0,1fr)_56px_auto] items-center gap-3 border-b border-slate-800/60 px-3 py-2 last:border-0 hover:bg-slate-800/40"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleFavorite(m.symbol)}
                    className={cn(
                      "text-sm transition",
                      fav ? "text-amber-400" : "text-slate-600 hover:text-amber-400",
                    )}
                    aria-label={fav ? "Retirer des favoris" : "Ajouter aux favoris"}
                  >
                    ★
                  </button>
                  {m.supported ? (
                    <Link
                      href={`/buy?crypto=${m.symbol}`}
                      className="flex min-w-0 items-center gap-2.5"
                    >
                      {identity}
                    </Link>
                  ) : (
                    <div className="flex min-w-0 items-center gap-2.5">{identity}</div>
                  )}
                </div>

                <div className="flex justify-center">
                  <Sparkline data={m.spark ?? []} positive={(pct ?? 0) >= 0} />
                </div>

                <div className="text-right">
                  <p
                    key={`${m.symbol}-${flashInfo?.n ?? 0}`}
                    className={cn(
                      "rounded px-1 font-mono text-xs font-bold tabular-nums text-slate-100",
                      flashInfo?.dir === "up"
                        ? "flash-up"
                        : flashInfo?.dir === "down"
                          ? "flash-down"
                          : "",
                    )}
                  >
                    {fmtRwfPrice(m.price, m.fiatCurrency)}
                  </p>
                  <p className="text-[10px] tabular-nums text-slate-500">
                    {m.priceUsd !== null ? fmtUsd(m.priceUsd) : "—"}
                    {pct !== null && (
                      <span
                        className={cn(
                          "ml-1 font-semibold",
                          pct >= 0 ? "text-emerald-300" : "text-red-300",
                        )}
                      >
                        {pct >= 0 ? "+" : ""}
                        {pct.toFixed(2)}%
                      </span>
                    )}
                  </p>
                </div>
              </div>
            );
          })}
          <div
            ref={sentinelRef}
            className="flex items-center justify-center py-3 text-[11px] text-slate-500"
          >
            {hasMore
              ? "Chargement de plus de marchés…"
              : rows.length > 0
                ? `${rows.length} marchés affichés`
                : ""}
          </div>
        </div>
      )}
    </div>
  );
}
