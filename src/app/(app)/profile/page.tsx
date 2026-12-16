"use client";

import { useEffect, useState } from "react";
import { Bell, Smartphone, Trash2 } from "lucide-react";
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
  // Appareils push enregistrés (APK)
  const [devices, setDevices] = useState<
    { id: string; token: string; platform: string; lastSeenAt: string | null }[]
  >([]);
  const [devicesLoading, setDevicesLoading] = useState(false);

  function loadDevices() {
    setDevicesLoading(true);
    api
      .get<{ tokens: typeof devices }>("/api/me/device-tokens")
      .then((d) => setDevices(d.tokens))
      .catch(() => setDevices([]))
      .finally(() => setDevicesLoading(false));
  }

  useEffect(() => {
    loadDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function removeDevice(id: string) {
    try {
      await api.delete(`/api/me/device-tokens/${id}`);
      setDevices((prev) => prev.filter((t) => t.id !== id));
      setToast("Appareil désinscrit du push");
    } catch {
      /* best-effort */
    }
  }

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
        <h1 className="text-2xl font-black text-slate-50">Mon profil</h1>
        <p className="text-sm text-slate-400">Compte créé le {fmtDate(me?.user.created_at)}</p>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      <div className="card p-5">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-bold text-slate-50">{me?.user.email}</p>
            <p className="text-xs text-slate-400">Compte {me?.user.status === "ACTIVE" ? "actif" : me?.user.status}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-400">Vérification d&apos;identité</p>
            <span
              className={`text-sm font-bold ${
                me?.user.kyc_status === "APPROVED"
                  ? "text-emerald-600"
                  : me?.user.kyc_status === "PENDING"
                    ? "text-orange-600"
                    : "text-slate-400"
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
        <h2 className="font-bold text-slate-50">Informations personnelles</h2>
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

      {/* Notifications & appareils */}
      <section className="card p-5">
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-accent-400" />
          <h2 className="font-bold text-slate-50">Notifications</h2>
        </div>
        <div className="mt-4 space-y-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
            <p className="text-sm font-bold text-slate-50">E-mail</p>
            <p className="text-xs text-slate-400">
              Toujours actif — étapes, paiements et envois.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
            <p className="text-sm font-bold text-slate-50">WhatsApp</p>
            <p className="text-xs text-slate-400">
              Opt-in sur consentement explicite (réception d&apos;OTP et d&apos;étapes).
              Pour stopper les messages : répondre STOP au fil de discussion MGX.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-50">Push mobile (APK)</p>
              <span className="text-xs text-slate-400">{devices.length} appareil(s)</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Enregistré automatiquement par l&apos;application MGX Android/iOS. Le jeton est
              révocable à tout moment.
            </p>
            {devicesLoading ? (
              <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                <Spinner className="h-3.5 w-3.5" /> Chargement…
              </p>
            ) : devices.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                Aucun appareil — ouvrez l&apos;APK MGX pour activer les notifications push.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {devices.map((d) => (
                  <li
                    key={d.id}
                    className="flex items-center justify-between gap-3 rounded-lg bg-slate-950/60 px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Smartphone size={14} className="shrink-0 text-slate-400" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-200">
                          {d.platform} · {d.token.slice(0, 10)}…
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Vu {d.lastSeenAt ? fmtDate(d.lastSeenAt) : "jamais"}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => removeDevice(d.id)}
                      aria-label="Retirer l'appareil"
                      className="rounded-lg p-2 text-slate-500 transition hover:bg-red-500/15 hover:text-red-300"
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
