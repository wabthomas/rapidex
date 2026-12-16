"use client";

import { createContext, useContext } from "react";
import type { AppLang } from "@/lib/i18n";

export type ThemeMode = "dark" | "light" | "system";

export interface ClientPrefs {
  lang: AppLang;
  setLang: (lang: AppLang) => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  /** Recharge le profil affiché dans l'enveloppe (nom, initiale…). */
  refreshUser: () => void;
}

export const ClientPrefsContext = createContext<ClientPrefs | null>(null);

export function useClientPrefs(): ClientPrefs {
  const ctx = useContext(ClientPrefsContext);
  if (!ctx) throw new Error("useClientPrefs doit être utilisé sous AppLayout");
  return ctx;
}
