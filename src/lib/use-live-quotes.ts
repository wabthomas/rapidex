"use client";

import { useEffect, useRef, useState } from "react";

export interface LiveQuote {
  priceUsd: number;
  changePct: number | null;
  volumeUsd: number | null;
}

/** Paires Binance pour les cryptos du catalogue. */
const PAIR_BY_SYMBOL: Record<string, string> = {
  BTC: "BTCUSDT",
  ETH: "ETHUSDT",
  USDC: "USDCUSDT",
  SOL: "SOLUSDT",
  TRX: "TRXUSDT",
};

const BINANCE_REST = "https://api.binance.com";
const FX_URL = "https://open.er-api.com/v6/latest/USD";
const WS_BASE = "wss://stream.binance.com:9443/stream?streams=";
const RECONNECT_MS = 5_000;
const REST_FALLBACK_MS = 15_000;
const FX_REFRESH_MS = 120_000;

/**
 * Cours en direct Binance (WebSocket miniTicker ~1 s + repli REST)
 * et taux USD→RWF live. Utilisé par l'accueil pour ses mini-marchés.
 */
export function useLiveQuotes(symbols: string[]): {
  quotes: Record<string, LiveQuote>;
  usdRwf: number | null;
} {
  const symbolsKey = symbols.join(",");
  const [quotes, setQuotes] = useState<Record<string, LiveQuote>>({});
  const [usdRwf, setUsdRwf] = useState<number | null>(null);
  const wsStatusRef = useRef<"connecting" | "live" | "offline">("connecting");

  // Taux de change USD → RWF en direct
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
        /* repli sur le taux du catalogue */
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

  // USDT synthétique (1 USDT ≈ 1 USD)
  useEffect(() => {
    if (!usdRwf) return;
    setQuotes((prev) => {
      if (!symbolsKey.split(",").includes("USDT") || prev.USDT) return prev;
      return { ...prev, USDT: { priceUsd: 1, changePct: null, volumeUsd: null } };
    });
  }, [usdRwf, symbolsKey]);

  // Flux WebSocket miniTicker par paire
  useEffect(() => {
    const list = symbolsKey ? symbolsKey.split(",") : [];
    const pairs = list
      .map((symbol) => PAIR_BY_SYMBOL[symbol])
      .filter((pair): pair is string => Boolean(pair));
    if (pairs.length === 0) return;
    const symbolByPair = new Map(pairs.map((pair) => [pair, pair.slice(0, -4)]));
    let ws: WebSocket | null = null;
    let closed = false;
    let timer: number | null = null;

    const connect = () => {
      if (closed) return;
      wsStatusRef.current = "connecting";
      try {
        ws = new WebSocket(
          `${WS_BASE}${pairs.map((pair) => `${pair.toLowerCase()}@miniTicker`).join("/")}`,
        );
      } catch {
        wsStatusRef.current = "offline";
        timer = window.setTimeout(connect, RECONNECT_MS);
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
          const symbol = symbolByPair.get(d.s);
          if (!symbol) return;
          const priceUsd = Number(d.c);
          if (!Number.isFinite(priceUsd)) return;
          const open = Number(d.o);
          const changePct =
            Number.isFinite(open) && open > 0 ? ((priceUsd - open) / open) * 100 : null;
          const volumeUsd = Number(d.q);
          setQuotes((prev) => ({
            ...prev,
            [symbol]: {
              priceUsd,
              changePct,
              volumeUsd: Number.isFinite(volumeUsd) ? volumeUsd : null,
            },
          }));
        } catch {
          /* message ignoré */
        }
      };
      ws.onclose = () => {
        if (closed) return;
        wsStatusRef.current = "offline";
        timer = window.setTimeout(connect, RECONNECT_MS);
      };
    };

    connect();
    return () => {
      closed = true;
      if (timer !== null) window.clearTimeout(timer);
      try {
        ws?.close();
      } catch {
        /* ignore */
      }
    };
  }, [symbolsKey]);

  // Chargement initial + repli REST lorsque le WebSocket est hors ligne
  useEffect(() => {
    const list = symbolsKey ? symbolsKey.split(",") : [];
    const pairs = list
      .map((symbol) => PAIR_BY_SYMBOL[symbol])
      .filter((pair): pair is string => Boolean(pair));
    if (pairs.length === 0) return;
    const symbolByPair = new Map(pairs.map((pair) => [pair, pair.slice(0, -4)]));
    let cancelled = false;

    async function load() {
      if (wsStatusRef.current === "live") return;
      try {
        const res = await fetch(
          `${BINANCE_REST}/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(pairs))}`,
          { cache: "no-store" },
        );
        if (!res.ok || cancelled) return;
        const data: unknown = await res.json();
        if (!Array.isArray(data)) return;
        const updates: Record<string, LiveQuote> = {};
        for (const raw of data as {
          symbol?: string;
          lastPrice?: string;
          priceChangePercent?: string;
          quoteVolume?: string;
        }[]) {
          const symbol = raw.symbol ? symbolByPair.get(raw.symbol) : undefined;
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
        if (Object.keys(updates).length > 0) {
          setQuotes((prev) => ({ ...prev, ...updates }));
        }
      } catch {
        /* repli sur les taux du catalogue */
      }
    }

    void load();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REST_FALLBACK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [symbolsKey]);

  return { quotes, usdRwf };
}
