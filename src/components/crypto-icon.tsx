"use client";

import { useState } from "react";
import { cn } from "@/components/ui";

/** Logos locaux disponibles (public/icons/crypto). */
const LOCAL_ICONS = new Set(["BTC", "ETH", "SOL", "TRX", "USDC", "USDT", "PNUT", "EUR"]);

/**
 * Logo réel d'une cryptomonnaie (assets locaux CC0 — public/icons/crypto).
 * Repli : pastille lettre si l'asset est absent (symbole inconnu).
 */
export function CryptoIcon({
  symbol,
  size = 28,
  className,
  src,
}: {
  symbol: string;
  size?: number;
  className?: string;
  /** Logo officiel distant (ex. Binance) utilisé si aucun logo local n'existe. */
  src?: string | null;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const upper = symbol.toUpperCase();
  const localUrl = LOCAL_ICONS.has(upper)
    ? `/icons/crypto/${upper.toLowerCase()}.png`
    : null;
  const url = localUrl ?? src ?? null;

  if (!url || failedUrl === url) {
    return (
      <span
        aria-hidden
        style={{ width: size, height: size }}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-full bg-slate-800 text-[10px] font-black text-accent-400",
          className,
        )}
      >
        {symbol.slice(0, 3)}
      </span>
    );
  }

  return (
    <img
      key={url}
      src={url}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailedUrl(url)}
      className={cn("shrink-0 object-contain", className)}
    />
  );
}
