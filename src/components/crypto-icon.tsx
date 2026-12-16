"use client";

import { useState } from "react";
import { cn } from "@/components/ui";
import { CRYPTO_ICON_FILES } from "@/lib/crypto-icons";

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
  const file = CRYPTO_ICON_FILES[upper];
  const localUrl = file ? `/icons/crypto/${file}` : null;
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
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
      className={cn("shrink-0 object-contain", className)}
    />
  );
}
