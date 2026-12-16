"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ClipboardList,
  ShieldCheck,
  Bitcoin,
  Settings,
  Users,
  ScrollText,
  Scale,
  IdCard,
  LogOut,
  KeyRound,
} from "lucide-react";
import { api, setTotpCode, getTotpCode, RequestError } from "@/lib/api-client";
import { Logo, Spinner, Alert, cn } from "@/components/ui";

interface AdminMe {
  fullName: string;
  role: string;
  roleName: string;
  permissions: string[];
  totpEnabled: boolean;
  requires2faSetup: boolean;
}

const NAV = [
  { href: "/admin", label: "Tableau de bord", icon: LayoutDashboard, perm: null },
  { href: "/admin/verification", label: "Vérification", icon: ShieldCheck, perm: "payments.read" },
  { href: "/admin/transfers", label: "Exécution crypto", icon: Bitcoin, perm: "transfers.execute" },
  { href: "/admin/orders", label: "Commandes", icon: ClipboardList, perm: "orders.read" },
  { href: "/admin/kyc", label: "Identités (KYC)", icon: IdCard, perm: "kyc.review" },
  { href: "/admin/disputes", label: "Litiges & remboursements", icon: Scale, perm: "orders.read" },
  { href: "/admin/users", label: "Utilisateurs", icon: Users, perm: "users.read" },
  { href: "/admin/settings", label: "Paramètres", icon: Settings, perm: "settings.manage" },
  { href: "/admin/audit", label: "Journal d'audit", icon: ScrollText, perm: "audit.read" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<AdminMe | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [totpInput, setTotpInput] = useState("");
  const [totpError, setTotpError] = useState<string | null>(null);
  const [showTotp, setShowTotp] = useState(false);
  const [verifyingTotp, setVerifyingTotp] = useState(false);

  const load = useCallback(() => {
    api
      .get<AdminMe>("/api/admin/me")
      .then((m) => {
        setMe(m);
      })
      .catch((e) => {
        if (e instanceof RequestError && e.status === 403) setLoadError("Accès administrateur refusé");
        else if (e instanceof RequestError && e.status === 401) router.push("/login");
        else setLoadError(e.message);
      });
  }, [router]);

  useEffect(load, [load, pathname]);

  useEffect(() => {
    const onTotpRequired = (ev: Event) => {
      const msg = (ev as CustomEvent<string>).detail;
      setTotpInput("");
      setTotpError(msg || "Saisissez un nouveau code 2FA à 6 chiffres");
      setShowTotp(true);
    };
    window.addEventListener("mgx:totp-required", onTotpRequired);
    return () => window.removeEventListener("mgx:totp-required", onTotpRequired);
  }, []);

  async function logout() {
    await api.post("/api/auth/logout");
    router.push("/");
    router.refresh();
  }

  async function saveTotp(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(totpInput)) {
      setTotpError("Code à 6 chiffres attendu");
      return;
    }
    setVerifyingTotp(true);
    setTotpCode(totpInput);
    try {
      // Valide immédiatement le code et ouvre la session 2FA (30 min) :
      // les étapes suivantes ne redemandent plus de code.
      await api.post("/api/admin/2fa/verify");
      setTotpError(null);
      setTotpInput("");
      setShowTotp(false);
      load();
    } catch (err) {
      setTotpCode(null);
      setTotpError(err instanceof RequestError ? err.message : "Vérification impossible");
    } finally {
      setVerifyingTotp(false);
    }
  }

  if (loadError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-800/60 p-6">
        <div className="card max-w-md p-6 text-center">
          <Alert kind="error">{loadError}</Alert>
          <Link href="/dashboard" className="btn-secondary mt-4">Retour à l&apos;espace client</Link>
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }

  const perms = new Set(me.permissions);

  return (
    <div className="min-h-screen bg-slate-800">
      {/* Sidebar admin */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col bg-navy-950 text-white lg:flex">
        <div className="flex h-16 items-center justify-between px-5">
          <Link href="/admin">
            <Logo light />
          </Link>
          <span className="rounded bg-accent-500/20 px-1.5 py-0.5 text-[10px] font-bold text-accent-400">
            ADMIN
          </span>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 pt-2">
          {NAV.filter((n) => !n.perm || perms.has(n.perm)).map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-[13px] font-medium transition",
                  active ? "bg-accent-500 text-slate-50" : "text-slate-500 hover:bg-slate-900/5 hover:text-white",
                )}
              >
                <Icon size={16} aria-hidden />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-white/10 p-4">
          <p className="truncate text-xs font-semibold text-white">{me.fullName}</p>
          <p className="text-[11px] text-slate-500">{me.roleName}</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <Link href="/dashboard" className="text-[11px] text-accent-400 hover:underline">
              Vue client
            </Link>
            {me.totpEnabled && (
              <button
                type="button"
                onClick={() => {
                  setTotpInput("");
                  setTotpError(null);
                  setShowTotp(true);
                }}
                className="flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200"
              >
                <KeyRound size={12} /> Code 2FA
              </button>
            )}
            <button onClick={logout} className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-white">
              <LogOut size={12} /> Quitter
            </button>
          </div>
        </div>
      </aside>

      {/* Topbar mobile admin */}
      <div className="lg:hidden">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-navy-950 px-4 text-white">
          <Link href="/admin"><Logo light /></Link>
          <div className="flex gap-3 text-xs">
            <Link href="/admin/orders" className="text-accent-400">Commandes</Link>
            <Link href="/admin/verification" className="text-accent-400">Vérif.</Link>
            <button onClick={logout} className="text-slate-500"><LogOut size={16} /></button>
          </div>
        </header>
        <nav className="flex gap-1 overflow-x-auto border-b border-slate-700 bg-slate-900 px-2 py-1.5">
          {NAV.filter((n) => !n.perm || perms.has(n.perm)).map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold",
                pathname === href || pathname.startsWith(href + "/")
                  ? "bg-navy-800 text-white"
                  : "text-slate-400",
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="lg:pl-64">
        <main className="mx-auto max-w-7xl px-4 py-6">
          {!me.totpEnabled && pathname !== "/admin/settings" && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-500/15 px-4 py-3 text-sm text-amber-950">
              <div className="flex items-center gap-2.5">
                <KeyRound size={18} className="shrink-0 text-amber-600" />
                <span>
                  <strong>2FA non activée</strong> — activez l&apos;authentification à deux facteurs pour effectuer des actions d&apos;administration.
                </span>
              </div>
              <Link href="/admin/settings?setup2fa=1" className="btn-primary px-3.5 py-1.5 text-xs">
                Configurer la 2FA
              </Link>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Modale TOTP (uniquement quand la 2FA est déjà activée) */}
      {showTotp && me.totpEnabled && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/70 p-4">
          <form onSubmit={saveTotp} className="card w-full max-w-sm p-6">
            <KeyRound size={28} className="text-accent-600" />
            <h2 className="mt-3 text-lg font-black text-slate-50">Code de vérification</h2>
            <p className="mt-1 text-sm text-slate-400">
              Saisissez le code à 6 chiffres de votre application d&apos;authentification. Il reste
              valable 30 minutes pour toutes les actions sensibles de la session.
            </p>
            {totpError && (
              <div className="mt-3">
                <Alert kind="error">{totpError}</Alert>
              </div>
            )}
            <input
              className="input mt-4 text-center font-mono text-lg tracking-[0.4em]"
              inputMode="numeric"
              maxLength={6}
              placeholder="••••••"
              value={totpInput}
              onChange={(e) => setTotpInput(e.target.value.replace(/\D/g, ""))}
              autoFocus
            />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setShowTotp(false)}
                className="btn-secondary flex-1"
              >
                Fermer
              </button>
              <button type="submit" disabled={verifyingTotp} className="btn-primary flex-1">
                {verifyingTotp && <Spinner className="h-4 w-4 text-white" />}
                Valider
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Code mémorisé — bandeau discret cliquable */}
      {me.totpEnabled && (
        <button
          type="button"
          onClick={() => {
            setTotpInput("");
            setTotpError(null);
            setShowTotp(true);
          }}
          className="fixed bottom-3 right-3 z-30 flex items-center gap-1.5 rounded-lg bg-navy-900/90 px-3 py-1.5 text-[11px] font-medium text-accent-400 shadow-lg hover:bg-navy-800"
        >
          <KeyRound size={12} />
          {getTotpCode() ? "2FA active · actualiser le code" : "Saisir le code 2FA"}
        </button>
      )}
    </div>
  );
}
