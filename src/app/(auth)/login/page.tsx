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
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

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
