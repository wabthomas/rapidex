"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, RequestError } from "@/lib/api-client";
import { Alert, Spinner } from "@/components/ui";

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ fullName: "", email: "", password: "", phone: "" });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function set<K extends keyof typeof form>(k: K, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (form.password.length < 8) {
      setError("Le mot de passe doit contenir au moins 8 caractères");
      return;
    }
    setLoading(true);
    try {
      await api.post("/api/auth/register", {
        fullName: form.fullName,
        email: form.email,
        password: form.password,
        phone: form.phone || undefined,
        country: "RW",
      });
      // Connexion automatique
      await api.post("/api/auth/login", { email: form.email, password: form.password });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Inscription impossible");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card p-7">
      <h1 className="text-2xl font-black text-slate-50">Créer un compte</h1>
      <p className="mt-1 text-sm text-slate-400">
        Rejoignez MG-Exchange pour acheter des crypto par Mobile Money.
      </p>

      {error && (
        <div className="mt-4">
          <Alert kind="error">{error}</Alert>
        </div>
      )}

      <form onSubmit={onSubmit} className="mt-5 space-y-4">
        <div>
          <label className="label" htmlFor="fullName">Nom complet</label>
          <input
            id="fullName"
            required
            className="input"
            autoComplete="name"
            value={form.fullName}
            onChange={(e) => set("fullName", e.target.value)}
            placeholder="Jean Kabila"
          />
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            required
            className="input"
            autoComplete="email"
            value={form.email}
            onChange={(e) => set("email", e.target.value)}
            placeholder="vous@exemple.com"
          />
        </div>
        <div>
          <label className="label" htmlFor="phone">Téléphone Mobile Money (optionnel)</label>
          <input
            id="phone"
            className="input"
            autoComplete="tel"
            value={form.phone}
            onChange={(e) => set("phone", e.target.value)}
            placeholder="+250 7xx xxx xxx"
          />
        </div>
        <div>
          <label className="label" htmlFor="password">Mot de passe</label>
          <input
            id="password"
            type="password"
            required
            minLength={8}
            className="input"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            placeholder="8 caractères minimum"
          />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={loading}>
          {loading && <Spinner className="h-4 w-4 text-white" />}
          S&apos;inscrire
        </button>
      </form>

      {/* ---- Inscription / connexion Google ---- */}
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

      <p className="mt-4 text-center text-sm text-slate-400">
        Déjà inscrit ?{" "}
        <Link href="/login" className="font-medium text-accent-600 hover:underline">
          Se connecter
        </Link>
      </p>
    </div>
  );
}
