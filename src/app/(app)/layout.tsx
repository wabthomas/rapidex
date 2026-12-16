"use client";

import { useEffect, useState } from "react";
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
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { Logo, Spinner, cn } from "@/components/ui";

interface Me {
  user: { full_name: string | null; email: string };
  role: string;
}

const NAV = [
  { href: "/dashboard", label: "Accueil", icon: Home },
  { href: "/markets", label: "Marchés", icon: TrendingUp },
  { href: "/buy", label: "Acheter", icon: PlusCircle },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/profile", label: "Profil", icon: User },
];

/** Barre inférieure mobile : 4 onglets (sans Acheter ni Profil). */
const MOBILE_NAV = [
  { href: "/dashboard", label: "Accueil", icon: Home },
  { href: "/markets", label: "Marchés", icon: TrendingUp },
  { href: "/portfolio", label: "Actifs", icon: Wallet },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
];

const MORE = [
  { href: "/portfolio", label: "Portfolio" },
  { href: "/notifications", label: "Notifications" },
  { href: "/kyc", label: "Vérification d'identité" },
  { href: "/support", label: "Assistance & réclamations" },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [unread, setUnread] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    api.get<Me>("/api/me").then(setMe).catch(() => router.push("/login"));
    api
      .get<{ unreadCount: number }>("/api/notifications")
      .then((n) => setUnread(n.unreadCount))
      .catch(() => undefined);
  }, [pathname, router]);

  async function logout() {
    await api.post("/api/auth/logout");
    router.push("/");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-800/60">
      {/* Barre latérale desktop */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col bg-navy-900 text-white md:flex">
        <div className="flex h-16 items-center px-5">
          <Link href="/dashboard">
            <Logo light />
          </Link>
        </div>
        <nav className="flex-1 space-y-1 px-3 pt-2">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
                  active ? "bg-accent-500/15 text-accent-400" : "text-slate-300 hover:bg-slate-900/5 hover:text-white",
                )}
              >
                <Icon size={18} aria-hidden />
                {label}
              </Link>
            );
          })}
          <div className="my-3 border-t border-white/10" />
          {MORE.map(({ href, label }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition",
                  active ? "bg-accent-500/15 text-accent-400" : "text-slate-500 hover:bg-slate-900/5 hover:text-white",
                )}
              >
                {label === "Notifications" && (
                  <span className="relative">
                    <Bell size={16} aria-hidden />
                    {unread > 0 && (
                      <span className="absolute -right-1.5 -top-1.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-orange-500/150 px-0.5 text-[9px] font-bold text-white">
                        {unread > 9 ? "9+" : unread}
                      </span>
                    )}
                  </span>
                )}
                {label !== "Notifications" && <span className="w-4" aria-hidden />}
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-3">
          <p className="truncate px-2 text-xs text-slate-500">
            {me?.user.full_name ?? me?.user.email ?? "…"}
          </p>
          <button onClick={logout} className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-300 hover:bg-slate-900/5 hover:text-white">
            <LogOut size={16} aria-hidden /> Déconnexion
          </button>
        </div>
      </aside>

      {/* Contenu */}
      <div className="md:pl-60">
        {/* Topbar mobile */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-700 bg-slate-900/95 px-4 backdrop-blur md:h-16">
          <div className="md:hidden">
            <Logo />
          </div>
          <p className="hidden text-sm font-semibold text-slate-50 md:block">
            {me?.user.full_name ?? "Espace client"}
          </p>
          <div className="flex items-center gap-2">
            <Link
              href="/notifications"
              className="relative rounded-lg p-2 text-slate-400 hover:bg-slate-800"
              aria-label="Notifications"
            >
              <Bell size={18} />
              {unread > 0 && (
                <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-orange-500/150" />
              )}
            </Link>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-800 text-xs font-bold text-accent-400"
              aria-label="Menu"
            >
              {(me?.user.full_name ?? "U").slice(0, 1).toUpperCase()}
            </button>
            {menuOpen && (
              <div className="absolute right-3 top-14 z-50 w-52 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 py-1 shadow-lg">
                <Link href="/profile" className="block px-4 py-2.5 text-sm hover:bg-slate-800/60" onClick={() => setMenuOpen(false)}>
                  Mon profil
                </Link>
                <Link href="/support" className="block px-4 py-2.5 text-sm hover:bg-slate-800/60" onClick={() => setMenuOpen(false)}>
                  Assistance
                </Link>
                <button onClick={logout} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-500/15">
                  <LogOut size={14} /> Déconnexion
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="mx-auto max-w-5xl px-4 pb-24 pt-6 md:pb-10">{children}</main>
      </div>

      {/* Navigation inférieure mobile */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-700 bg-slate-900 md:hidden">
        <div className="grid grid-cols-4">
          {MOBILE_NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium",
                  active ? "text-accent-600" : "text-slate-400",
                )}
              >
                <Icon size={20} aria-hidden />
                {label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
