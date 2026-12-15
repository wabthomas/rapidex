"use client";

import { useEffect, useState } from "react";
import { api, fmtDate, RequestError } from "@/lib/api-client";
import { Alert, LoadingBlock, Spinner, Toast, StatusBadge } from "@/components/ui";

interface Me {
  user: {
    email: string;
    full_name: string | null;
    phone: string | null;
    country: string | null;
    kyc_status: string;
    status: string;
    created_at: string;
  };
  profile: {
    city: string | null;
    address: string | null;
    date_of_birth: string | null;
    preferred_language: string;
    preferred_currency: string;
  } | null;
}

export default function ProfilePage() {
  const [me, setMe] = useState<Me | null>(null);
  const [form, setForm] = useState({ fullName: "", phone: "", city: "", address: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<Me>("/api/me")
      .then((m) => {
        setMe(m);
        setForm({
          fullName: m.user.full_name ?? "",
          phone: m.user.phone ?? "",
          city: m.profile?.city ?? "",
          address: m.profile?.address ?? "",
        });
      })
      .catch((e) => setError(e.message));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await api.patch("/api/me", form);
      setToast("Profil mis à jour");
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Mise à jour impossible");
    } finally {
      setSaving(false);
    }
  }

  if (!me && !error) return <LoadingBlock />;
  if (error && !me) return <Alert kind="error">{error}</Alert>;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Toast message={toast} onClose={() => setToast(null)} />
      <div>
        <h1 className="text-2xl font-black text-navy-900">Mon profil</h1>
        <p className="text-sm text-slate-500">Compte créé le {fmtDate(me?.user.created_at)}</p>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      <div className="card p-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-bold text-navy-900">{me?.user.email}</p>
            <p className="text-xs text-slate-500">Compte {me?.user.status === "ACTIVE" ? "actif" : me?.user.status}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500">Vérification d&apos;identité</p>
            <span
              className={`text-sm font-bold ${
                me?.user.kyc_status === "APPROVED"
                  ? "text-emerald-600"
                  : me?.user.kyc_status === "PENDING"
                    ? "text-orange-600"
                    : "text-slate-500"
              }`}
            >
              {me?.user.kyc_status === "APPROVED"
                ? "Vérifiée ✓"
                : me?.user.kyc_status === "PENDING"
                  ? "En cours"
                  : "Non requise / non soumise"}
            </span>
          </div>
        </div>
      </div>

      <form onSubmit={save} className="card space-y-4 p-5">
        <h2 className="font-bold text-navy-900">Informations personnelles</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="fullName">Nom complet</label>
            <input id="fullName" className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="phone">Téléphone</label>
            <input id="phone" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="city">Ville</label>
            <input id="city" className="input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
          </div>
          <div>
            <label className="label" htmlFor="address">Adresse</label>
            <input id="address" className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
        </div>
        <button type="submit" disabled={saving} className="btn-primary">
          {saving && <Spinner className="h-4 w-4 text-white" />}
          Enregistrer
        </button>
      </form>
    </div>
  );
}
