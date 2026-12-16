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

      <p className="mt-4 text-center text-sm text-slate-400">
        Déjà inscrit ?{" "}
        <Link href="/login" className="font-medium text-accent-600 hover:underline">
          Se connecter
        </Link>
      </p>
    </div>
  );
}
