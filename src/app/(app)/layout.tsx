"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  TrendingUp,
  PlusCircle,
  ArrowLeftRight,
  User,
  Bell,
  LogOut,
  Wallet,
  Settings,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { Logo, Spinner, cn } from "@/components/ui";
import { ClientPrefsContext, type ThemeMode } from "@/lib/client-prefs-context";
import { isAppLang, translate, type AppLang } from "@/lib/i18n";

interface Me {
  user: { full_name: string | null; email: string };
  profile: { preferred_language?: AppLang | null } | null;
  role: string;
}

const NAV = [
  { href: "/dashboard", key: "nav.dashboard", icon: Home },
  { href: "/markets", key: "nav.markets", icon: TrendingUp },
  { href: "/buy", key: "nav.buy", icon: PlusCircle },
  { href: "/transactions", key: "nav.transactions", icon: ArrowLeftRight },
  { href: "/profile", key: "nav.profile", icon: User },
];

/** Barre inférieure mobile : 4 onglets + onglet « Vous » (page Paramètres). */
const MOBILE_NAV = [
  { href: "/dashboard", key: "nav.dashboard", icon: Home },
  { href: "/markets", key: "nav.markets", icon: TrendingUp },
  { href: "/portfolio", key: "nav.assets", icon: Wallet },
  { href: "/transactions", key: "nav.transactions", icon: ArrowLeftRight },
  { href: "/settings", key: "nav.you", icon: User },
];

const MORE = [
  { href: "/portfolio", key: "more.portfolio" },
  { href: "/notifications", key: "more.notifications" },
  { href: "/kyc", key: "more.kyc" },
  { href: "/support", key: "more.support" },
];

/** Clé de traduction du titre affiché dans la topbar selon la route. */
function pageTitleKey(pathname: string): string {
  if (pathname === "/buy" || pathname.startsWith("/buy/")) return "title.trade";
  if (pathname.startsWith("/orders/")) return "title.order";
  if (pathname.startsWith("/settings")) return "shell.settings";
  if (pathname.startsWith("/dashboard")) return "nav.dashboard";
  if (pathname.startsWith("/markets")) return "nav.markets";
  if (pathname.startsWith("/transactions")) return "nav.transactions";
  if (pathname.startsWith("/portfolio")) return "nav.assets";
  if (pathname.startsWith("/profile")) return "nav.profile";
  if (pathname.startsWith("/notifications")) return "more.notifications";
  if (pathname.startsWith("/kyc")) return "title.kyc";
  if (pathname.startsWith("/support")) return "title.support";
  return "shell.client";
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [unread, setUnread] = useState(0);
  const [lang, setLang] = useState<AppLang>("fr");
  const [themeMode, setThemeMode] = useState<ThemeMode>("dark");
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">("dark");

  const t = (key: string) => translate(lang, key);
  const pageTitle = translate(lang, pageTitleKey(pathname));
  const isHome = pathname === "/dashboard";

  const loadMe = useCallback(() => {
    api
      .get<Me>("/api/me")
      .then((m) => {
        setMe(m);
        const serverLang = m.profile?.preferred_language;
        if (isAppLang(serverLang)) setLang(serverLang);
      })
      .catch(() => router.push("/login"));
  }, [router]);

  useEffect(() => {
    loadMe();
    api
      .get<{ unreadCount: number }>("/api/notifications")
      .then((n) => setUnread(n.unreadCount))
      .catch(() => undefined);
  }, [pathname, loadMe]);

  // Préférences locales (langue + thème)
  useEffect(() => {
    try {
      const storedLang = localStorage.getItem("mgx_lang");
      if (isAppLang(storedLang)) setLang(storedLang);
      const storedTheme = localStorage.getItem("mgx_theme");
      if (storedTheme === "dark" || storedTheme === "light" || storedTheme === "system") {
        setThemeMode(storedTheme);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      localStorage.setItem("mgx_lang", lang);
    } catch {
      /* ignore */
    }
  }, [lang]);

  useEffect(() => {
    document.title = `${pageTitle} · MG-Exchange`;
  }, [pageTitle]);

  useEffect(() => {
    try {
      localStorage.setItem("mgx_theme", themeMode);
    } catch {
      /* ignore */
    }
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () =>
      setResolvedTheme(themeMode === "system" ? (media.matches ? "light" : "dark") : themeMode);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [themeMode]);

  async function logout() {
    await api.post("/api/auth/logout");
    router.push("/");
    router.refresh();
  }

  function handleLangChange(next: AppLang) {
    setLang(next);
    try {
      localStorage.setItem("mgx_lang", next);
    } catch {
      /* ignore */
    }
    document.documentElement.lang = next;
  }

  return (
    <ClientPrefsContext.Provider
      value={{ lang, setLang: handleLangChange, themeMode, setThemeMode, refreshUser: loadMe }}
    >
    <div className="min-h-screen bg-slate-950 text-slate-200" data-theme={resolvedTheme}>
      {/* Barre latérale desktop (toujours sombre) */}
      <aside
        data-theme="dark"
        className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col bg-navy-900 text-white md:flex"
      >
        <div className="flex h-16 items-center px-5">
          <Link href="/dashboard">
            <Logo light />
          </Link>
        </div>
        <nav className="flex-1 space-y-1 px-3 pt-2">
          {NAV.map(({ href, key, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
                  active
                    ? "bg-accent-500/15 text-accent-400"
                    : "text-slate-300 hover:bg-slate-900/5 hover:text-white",
                )}
              >
                <Icon size={18} aria-hidden />
                {t(key)}
              </Link>
            );
          })}
          <div className="my-3 border-t border-white/10" />
          {MORE.map(({ href, key }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition",
                  active
                    ? "bg-accent-500/15 text-accent-400"
                    : "text-slate-500 hover:bg-slate-900/5 hover:text-white",
                )}
              >
                {key === "more.notifications" && (
                  <span className="relative">
                    <Bell size={16} aria-hidden />
                    {unread > 0 && (
                      <span className="absolute -right-1.5 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-orange-500/150 px-0.5 text-[9px] font-bold text-white">
                        {unread > 9 ? "9+" : unread}
                      </span>
                    )}
                  </span>
                )}
                {key !== "more.notifications" && <span className="w-4" aria-hidden />}
                {t(key)}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-3">
          <p className="truncate px-2 text-xs text-slate-500">
            {me?.user.full_name ?? me?.user.email ?? "…"}
          </p>
          <Link
            href="/settings"
            className={cn(
              "mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm transition",
              pathname.startsWith("/settings")
                ? "bg-accent-500/15 text-accent-400"
                : "text-slate-300 hover:bg-slate-900/5 hover:text-white",
            )}
          >
            <Settings size={16} aria-hidden /> {t("shell.settings")}
          </Link>
          <button
            onClick={logout}
            className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-300 hover:bg-slate-900/5 hover:text-white"
          >
            <LogOut size={16} aria-hidden /> {t("shell.logout")}
          </button>
        </div>
      </aside>

      {/* Contenu */}
      <div className="md:pl-60">
        {/* Topbar */}
        <header
          className={cn(
            "sticky top-0 z-30 flex h-14 items-center justify-between px-4 backdrop-blur md:h-16",
            isHome
              ? "border-b border-transparent bg-slate-950/95"
              : "border-b border-slate-700 bg-slate-900/95",
          )}
        >
          <Link
            href="/settings"
            className="flex min-w-0 items-center gap-2"
            aria-label={t("settings.title")}
            title={t("settings.title")}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy-800 text-xs font-bold text-accent-400">
              {(me?.user.full_name ?? "U").slice(0, 1).toUpperCase()}
            </span>
            <span className="hidden max-w-[180px] truncate text-sm font-semibold text-slate-50 md:block">
              {me?.user.full_name ?? t("shell.client")}
            </span>
          </Link>
          {!isHome && (
            <p className="pointer-events-none absolute left-1/2 top-1/2 max-w-[55%] -translate-x-1/2 -translate-y-1/2 truncate text-center text-base font-bold text-slate-50">
              {pageTitle}
            </p>
          )}
          <Link
            href="/notifications"
            className="relative rounded-lg p-2 text-slate-400 hover:bg-slate-800"
            aria-label={t("more.notifications")}
          >
            <Bell size={18} />
            {unread > 0 && (
              <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-orange-500/150" />
            )}
          </Link>
        </header>

        <main className="mx-auto max-w-5xl px-4 pb-28 pt-6 md:pb-10">{children}</main>
      </div>

      {/* Navigation inférieure mobile (dont onglet « Vous ») */}
      <nav className="fixed inset-x-3 bottom-3 z-40 md:hidden">
        <div className="mx-auto grid max-w-md grid-cols-5 gap-0.5 rounded-[26px] border border-slate-700/70 bg-slate-900/90 px-1.5 py-1.5 shadow-2xl shadow-black/50 backdrop-blur-xl">
          {MOBILE_NAV.map(({ href, key, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[10px] font-medium transition",
                  active
                    ? "bg-accent-500/15 text-accent-300"
                    : "text-slate-400 hover:text-slate-200",
                )}
              >
                <Icon size={19} aria-hidden />
                {t(key)}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
    </ClientPrefsContext.Provider>
  );
}
