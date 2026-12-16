"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api, RequestError } from "@/lib/api-client";
import { Alert, Spinner } from "@/components/ui";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(params.get("error"));
  const [loading, setLoading] = useState(false);
  // Connexion WhatsApp (OTP en2 étapes)
  const [waStep, setWaStep] = useState<"phone" | "code">("phone");
  const [waPhone, setWaPhone] = useState("");
  const [waCode, setWaCode] = useState("");
  const [waSentTo, setWaSentTo] = useState<string | null>(null);
  const [waBusy, setWaBusy] = useState(false);

  async function sendWaCode() {
    setError(null);
    setWaBusy(true);
    try {
      const res = await api.post<{ sentTo: string }>("/api/auth/whatsapp/send", {
        phone: waPhone,
      });
      setWaSentTo(res.sentTo);
      setWaStep("code");
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Envoi du code impossible");
    } finally {
      setWaBusy(false);
    }
  }

  async function verifyWaCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setWaBusy(true);
    try {
      const res = await api.post<{ isAdmin: boolean; requires2faSetup: boolean }>(
        "/api/auth/whatsapp/verify",
        { phone: waPhone, token: waCode },
      );
      const next = params.get("next");
      if (res.isAdmin)
        router.push(
          res.requires2faSetup
            ? "/admin/settings?setup2fa=1"
            : next && next.startsWith("/admin")
              ? next
              : "/admin",
        );
      else router.push(next && !next.startsWith("/admin") ? next : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Code incorrect");
    } finally {
      setWaBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.post<{ isAdmin: boolean; requires2faSetup: boolean }>(
        "/api/auth/login",
        { email, password },
      );
      const next = params.get("next");
      if (res.isAdmin) router.push(res.requires2faSetup ? "/admin/settings?setup2fa=1" : (next && next.startsWith("/admin") ? next : "/admin"));
      else router.push(next && !next.startsWith("/admin") ? next : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Connexion impossible");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card p-7">
      <h1 className="text-2xl font-black text-slate-50">Connexion</h1>
      <p className="mt-1 text-sm text-slate-400">Accédez à votre espace MG-Exchange.</p>

      {error && (
        <div className="mt-4">
          <Alert kind="error">{error}</Alert>
        </div>
      )}

      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="vous@exemple.com"
          />
        </div>
        <div>
          <label className="label" htmlFor="password">Mot de passe</label>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
          />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={loading}>
          {loading && <Spinner className="h-4 w-4 text-white" />}
          Se connecter
        </button>
      </form>

      <div className="mt-4 flex items-center justify-between text-sm">
        <Link href="/reset-password" className="text-accent-600 hover:underline">
          Mot de passe oublié ?
        </Link>
        <Link href="/register" className="font-medium text-slate-100 hover:underline">
          Créer un compte
        </Link>
      </div>

      {/* ---- Connexion sociale : Google ---- */}
      <div className="mt-6 flex items-center gap-3 text-xs font-bold uppercase tracking-wide text-slate-500">
        <span className="h-px flex-1 bg-slate-800" />
        ou continuer avec
        <span className="h-px flex-1 bg-slate-800" />
      </div>
      <a
        href="/api/auth/oauth/google"
        className="mt-4 flex w-full items-center justify-center gap-3 rounded-xl border border-slate-700 bg-slate-900 py-3 text-sm font-bold text-slate-100 transition hover:border-slate-500 hover:bg-slate-800"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
          <path
            fill="#4285F4"
            d="M23.52 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.59-5.17 3.59-8.65z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.73-4.95H1.26v3.09A12 12 0 0 0 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.27 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.26a12 12 0 0 0 0 10.76l4.01-3.09z"
          />
          <path
            fill="#EA4335"
            d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.44-3.44A11.97 11.97 0 0 0 1.26 6.62l4.01 3.09C6.22 6.86 8.87 4.75 12 4.75z"
          />
        </svg>
        Continuer avec Google
      </a>

      {/* ---- Connexion sociale : WhatsApp (OTP) ---- */}
      <div className="mt-6 flex items-center gap-3 text-xs font-bold uppercase tracking-wide text-slate-500">
        <span className="h-px flex-1 bg-slate-800" />
        ou par WhatsApp
        <span className="h-px flex-1 bg-slate-800" />
      </div>
      {waStep === "phone" ? (
        <div className="mt-4 flex gap-2">
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            className="input flex-1"
            placeholder="07… ou +2507…"
            value={waPhone}
            onChange={(e) => setWaPhone(e.target.value)}
            aria-label="Numéro WhatsApp"
          />
          <button
            type="button"
            onClick={sendWaCode}
            disabled={waBusy || waPhone.replace(/\D/g, "").length < 6}
            className="btn-primary shrink-0"
          >
            {waBusy && <Spinner className="h-4 w-4 text-white" />}
            Recevoir le code
          </button>
        </div>
      ) : (
        <form onSubmit={verifyWaCode} className="mt-4 space-y-3">
          <p className="text-xs text-slate-400">
            Code envoyé par WhatsApp au {waSentTo ?? "numéro fourni"} (valable60 s).
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              className="input flex-1 tracking-[0.4em]"
              placeholder="000000"
              value={waCode}
              onChange={(e) => setWaCode(e.target.value.replace(/\D/g, ""))}
              aria-label="Code à6 chiffres"
            />
            <button
              type="submit"
              disabled={waBusy || waCode.length !== 6}
              className="btn-primary shrink-0"
            >
              {waBusy && <Spinner className="h-4 w-4 text-white" />}
              Vérifier
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setWaStep("phone");
              setWaCode("");
              setWaSentTo(null);
            }}
            className="text-xs text-accent-600 hover:underline"
          >
            Modifier le numéro
          </button>
        </form>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
