"use client";

import { useState } from "react";
import { cn } from "@/components/ui";

/** Logos locaux disponibles (public/icons/crypto). */
const LOCAL_ICONS = new Set(["BTC", "ETH", "SOL", "TRX", "USDC", "USDT"]);

/**
 * Logo réel d'une cryptomonnaie (assets locaux CC0 — public/icons/crypto).
 * Repli : pastille lettre si l'asset est absent (symbole inconnu).
 */
export function CryptoIcon({
  symbol,
  size = 28,
  className,
}: {
  symbol: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !LOCAL_ICONS.has(symbol.toUpperCase())) {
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
      src={`/icons/crypto/${symbol.toLowerCase()}.png`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("shrink-0 object-contain", className)}
    />
  );
}
