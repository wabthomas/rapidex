"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api, RequestError } from "@/lib/api-client";
import { Alert, Spinner } from "@/components/ui";

function ResetContent() {
  const params = useSearchParams();
  const hasToken = Boolean(params.get("code") || params.get("type") === "recovery");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Écran 1 : demande de lien
  async function requestLink(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      await api.post("/api/auth/reset-password", { email });
      setMessage("Si un compte existe avec cet email, un lien de réinitialisation a été envoyé.");
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Envoi impossible");
    } finally {
      setLoading(false);
    }
  }

  // Écran 2 : nouveau mot de passe (après clic sur le lien)
  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("8 caractères minimum");
      return;
    }
    setLoading(true);
    try {
      await api.post("/api/auth/update-password", { password });
      setMessage("Mot de passe mis à jour. Vous pouvez vous connecter.");
      window.location.href = "/login";
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Mise à jour impossible");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card p-7">
      <h1 className="text-2xl font-black text-navy-900">
        {hasToken ? "Nouveau mot de passe" : "Mot de passe oublié"}
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        {hasToken
          ? "Choisissez un nouveau mot de passe pour votre compte."
          : "Nous vous enverrons un lien sécurisé de réinitialisation."}
      </p>

      {message && (
        <div className="mt-4">
          <Alert kind="success">{message}</Alert>
        </div>
      )}
      {error && (
        <div className="mt-4">
          <Alert kind="error">{error}</Alert>
        </div>
      )}

      {!hasToken ? (
        <form onSubmit={requestLink} className="mt-5 space-y-4">
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              required
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="vous@exemple.com"
            />
          </div>
          <button type="submit" className="btn-primary w-full" disabled={loading}>
            {loading && <Spinner className="h-4 w-4 text-white" />}
            Envoyer le lien
          </button>
        </form>
      ) : (
        <form onSubmit={savePassword} className="mt-5 space-y-4">
          <div>
            <label className="label" htmlFor="password">Nouveau mot de passe</label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="8 caractères minimum"
            />
          </div>
          <button type="submit" className="btn-primary w-full" disabled={loading}>
            {loading && <Spinner className="h-4 w-4 text-white" />}
            Enregistrer
          </button>
        </form>
      )}

      <p className="mt-4 text-center text-sm">
        <Link href="/login" className="font-medium text-accent-600 hover:underline">
          Retour à la connexion
        </Link>
      </p>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetContent />
    </Suspense>
  );
}
