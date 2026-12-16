"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Settings, KeyRound, Copy, CheckCircle2 } from "lucide-react";
import { api, RequestError } from "@/lib/api-client";
import { Alert, LoadingBlock, Spinner, Toast } from "@/components/ui";
import { setTotpCode } from "@/lib/api-client";

interface SettingsData {
  settings: Record<string, unknown>;
  rates: Record<string, { id: string; rate: string; source: string }>;
  fees: { code: string; name: string; fee_type: string; percentage: string; fixed_amount: string; is_active: boolean }[];
  paymentAccounts: {
    id: string;
    label: string;
    accountNumber: string;
    accountHolderName: string;
    country: string;
    currency: string;
    instructions: string | null;
    isActive: boolean;
    methodCode: string;
    methodName: string;
  }[];
  paymentMethods: { code: string; name: string }[];
  networks: { id: string; code: string; name: string; confirmationsRequired: number; isActive: boolean }[];
  depositAddresses: {
    id: string;
    networkCode: string;
    address: string;
    label: string | null;
    isActive: boolean;
  }[];
  channels: {
    pawapay: { enabled: boolean; configured: boolean; baseUrl: string | null };
    whatsapp: { enabled: boolean; configured: boolean; templates: string[] };
    push: { enabled: boolean; configured: boolean; activeTokens: number };
  };
}

type Tab = "general" | "rates" | "fees" | "accounts" | "networks" | "channels" | "2fa";

export default function AdminSettingsPage() {
  const searchParams = useSearchParams();
  const [data, setData] = useState<SettingsData | null>(null);
  const [tab, setTab] = useState<Tab>(searchParams.get("setup2fa") ? "2fa" : "general");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // États édition
  const [general, setGeneral] = useState<Record<string, string>>({});
  const [rates, setRates] = useState<Record<string, string>>({});
  const [fees, setFees] = useState<Record<string, string>>({});
  const [newAccount, setNewAccount] = useState({
    methodCode: "MTN_MOMO",
    label: "",
    accountNumber: "",
    accountHolderName: "MG Exchange Ltd",
    country: "RW",
    currency: "RWF",
    instructions: "",
  });

  // Adresses de dépôt plateforme (VENTE)
  const [depositEdits, setDepositEdits] = useState<
    Record<string, { id?: string; address: string; label: string; isActive: boolean }>
  >({});

  // 2FA
  const [setup, setSetup] = useState<{ secret: string; otpauth: string; qrDataUrl?: string } | null>(null);
  const [totpCode, setTotpCodeLocal] = useState("");
  const [copied, setCopied] = useState(false);

  // Canaux sortants (v3)
  const [chForm, setChForm] = useState({
    pawapayEnabled: false,
    whatsappEnabled: false,
    pushEnabled: false,
  });

  const load = useCallback(() => {
    api
      .get<SettingsData>("/api/admin/settings")
      .then((d) => {
        setData(d);
        const g: Record<string, string> = {};
        for (const k of ["payment_deadline_minutes", "min_order_fiat", "max_order_fiat", "kyc_required_above_fiat", "support_email"]) {
          g[k] = String(d.settings[k] ?? "");
        }
        setGeneral(g);
        const r: Record<string, string> = {};
        for (const [k, v] of Object.entries(d.rates)) r[k] = v.rate;
        setRates(r);
        const f: Record<string, string> = {};
        for (const fee of d.fees) f[fee.code] = fee.percentage;
        setFees(f);
        const dep: Record<string, { id?: string; address: string; label: string; isActive: boolean }> = {};
        for (const n of d.networks) {
          const existing = (d.depositAddresses ?? []).find(
            (a) => a.networkCode === n.code && a.isActive,
          );
          dep[n.code] = {
            id: existing?.id,
            address: existing?.address ?? "",
            label: existing?.label ?? "",
            isActive: Boolean(existing),
          };
        }
        setDepositEdits(dep);
        setChForm({
          pawapayEnabled: Boolean(d.channels?.pawapay?.enabled),
          whatsappEnabled: Boolean(d.channels?.whatsapp?.enabled),
          pushEnabled: Boolean(d.channels?.push?.enabled),
        });
      })
      .catch((e) => setError(e instanceof RequestError ? e.message : "Chargement impossible"));
  }, []);

  useEffect(load, [load]);

  async function save(body: Record<string, unknown>, msg: string) {
    setBusy(true);
    setError(null);
    try {
      await api.put("/api/admin/settings", body);
      setToast(msg);
      load();
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "Enregistrement impossible");
    } finally {
      setBusy(false);
    }
  }

  /** Synchronisation manuelle des taux depuis le marché (Binance + FX). */
  async function syncNow() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ ok: boolean; updated?: number; skipped?: number; error?: string }>(
        "/api/cron/sync-rates",
      );
      if (!r.ok) {
        setError(r.error ?? "Synchronisation échouée");
        return;
      }
      setToast(
        `Marché synchronisé — ${r.updated ?? 0} taux mis à jour, ${r.skipped ?? 0} inchangés`,
      );
      load();
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "Synchronisation impossible");
    } finally {
      setBusy(false);
    }
  }

  async function start2fa() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ secret: string; otpauth: string; qrDataUrl?: string }>("/api/admin/2fa/setup");
      setSetup(r);
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "Initialisation impossible");
    } finally {
      setBusy(false);
    }
  }

  async function enable2fa(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post("/api/admin/2fa/enable", { code: totpCode });
      setTotpCode(totpCode);
      setSetup(null);
      setToast("2FA activée ✓");
      load();
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Activation impossible");
    } finally {
      setBusy(false);
    }
  }

  if (!data && !error) return <LoadingBlock label="Chargement des paramètres…" />;

  const TABS: { id: Tab; label: string }[] = [
    { id: "general", label: "Général" },
    { id: "rates", label: "Taux de change" },
    { id: "fees", label: "Frais" },
    { id: "accounts", label: "Comptes Mobile Money" },
    { id: "networks", label: "Réseaux" },
    { id: "channels", label: "Canaux" },
    { id: "2fa", label: "Sécurité (2FA)" },
  ];

  return (
    <div className="space-y-5">
      <Toast message={toast} onClose={() => setToast(null)} />
      <div className="flex items-center gap-3">
        <Settings size={26} className="text-accent-600" />
        <div>
          <h1 className="text-2xl font-black text-slate-50">Paramètres</h1>
          <p className="text-sm text-slate-400">Taux, frais, comptes bénéficiaires, réseaux, sécurité.</p>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      <div className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
              tab === t.id ? "bg-navy-800 text-white" : "border border-slate-700 bg-slate-900 text-slate-400"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ===== Général ===== */}
      {tab === "general" && data && (
        <div className="card space-y-4 p-5">
          <h2 className="font-bold text-slate-50">Paramètres généraux</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Délai de paiement (minutes)</label>
              <input
                className="input"
                type="number"
                min={5}
                value={general.payment_deadline_minutes ?? ""}
                onChange={(e) => setGeneral({ ...general, payment_deadline_minutes: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Email du support</label>
              <input
                className="input"
                value={general.support_email ?? ""}
                onChange={(e) => setGeneral({ ...general, support_email: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Ordre minimum (RWF)</label>
              <input
                className="input"
                value={general.min_order_fiat ?? ""}
                onChange={(e) => setGeneral({ ...general, min_order_fiat: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Ordre maximum (RWF)</label>
              <input
                className="input"
                value={general.max_order_fiat ?? ""}
                onChange={(e) => setGeneral({ ...general, max_order_fiat: e.target.value })}
              />
            </div>
            <div>
              <label className="label">KYC obligatoire au-delà de (RWF)</label>
              <input
                className="input"
                value={general.kyc_required_above_fiat ?? ""}
                onChange={(e) => setGeneral({ ...general, kyc_required_above_fiat: e.target.value })}
              />
            </div>
          </div>
          <p className="rounded-xl bg-orange-500/15 p-3 text-xs text-orange-300">
            Mode démonstration : {String(data.settings["demo_mode"]) === "true" ? "ACTIF — données fictives marquées" : "désactivé"}
          </p>
          <button
            disabled={busy}
            onClick={() =>
              save(
                {
                  general: {
                    paymentDeadlineMinutes: Number(general.payment_deadline_minutes),
                    minOrderFiat: general.min_order_fiat,
                    maxOrderFiat: general.max_order_fiat,
                    kycRequiredAboveFiat: general.kyc_required_above_fiat,
                    supportEmail: general.support_email,
                  },
                },
                "Paramètres enregistrés",
              )
            }
            className="btn-primary"
          >
            {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Enregistrer
          </button>
        </div>
      )}

      {/* ===== Taux ===== */}
      {tab === "rates" && data && (
        <div className="card space-y-4 p-5">
          <h2 className="font-bold text-slate-50">Taux de change (RWF)</h2>
          <p className="text-xs text-slate-400">
            Le taux est figé sur chaque commande au moment de sa création. La mise à jour clôture
            l&apos;ancien taux et ouvre le nouveau (historique conservé).
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.entries(data.rates).map(([key]) => (
              <div key={key} className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-sm font-bold text-slate-50">{key}</span>
                <input
                  className="input"
                  value={rates[key] ?? ""}
                  onChange={(e) => setRates({ ...rates, [key]: e.target.value })}
                />
              </div>
            ))}
          </div>
          <button
            disabled={busy}
            onClick={() =>
              save(
                {
                  rates: Object.entries(rates).map(([key, rate]) => {
                    const [cryptoSymbol, currency] = key.split("/");
                    return { cryptoSymbol, rate, currency };
                  }),
                },
                "Taux mis à jour",
              )
            }
            className="btn-primary"
          >
            {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Mettre à jour les taux
          </button>
          <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4">
            <button disabled={busy} onClick={syncNow} className="btn-secondary">
              {busy ? <Spinner className="h-4 w-4" /> : null} Synchroniser maintenant
              (Binance + FX)
            </button>
            <p className="text-xs text-slate-500">
              Récupère les prix publics (Binance + FX) et recalcule les taux RWF. Le cron
              respecte vos saisies manuelles ; ce bouton force la reprise du rythme marché.
            </p>
          </div>
        </div>
      )}

      {/* ===== Frais ===== */}
      {tab === "fees" && data && (
        <div className="card space-y-4 p-5">
          <h2 className="font-bold text-slate-50">Frais</h2>
          <div className="space-y-3">
            {data.fees.map((f) => (
              <div key={f.code} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-50">{f.name}</p>
                  <p className="text-xs text-slate-500">{f.code} · {f.fee_type}</p>
                </div>
                {f.fee_type !== "FIXED" ? (
                  <div className="flex items-center gap-1">
                    <input
                      className="input w-24"
                      value={fees[f.code] ?? f.percentage}
                      onChange={(e) => setFees({ ...fees, [f.code]: e.target.value })}
                    />
                    <span className="text-sm font-bold text-slate-400">%</span>
                  </div>
                ) : (
                  <span className="text-sm font-bold">{f.fixed_amount} RWF</span>
                )}
                <span className={`text-xs font-semibold ${f.is_active ? "text-emerald-600" : "text-slate-500"}`}>
                  {f.is_active ? "Actif" : "Inactif"}
                </span>
              </div>
            ))}
          </div>
          <button
            disabled={busy}
            onClick={() =>
              save(
                {
                  fees: Object.entries(fees).map(([code, percentage]) => ({ code, percentage })),
                },
                "Frais enregistrés",
              )
            }
            className="btn-primary"
          >
            {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Enregistrer les frais
          </button>
        </div>
      )}

      {/* ===== Comptes Mobile Money ===== */}
      {tab === "accounts" && data && (
        <div className="space-y-4">
          <div className="card overflow-hidden">
            <div className="border-b border-slate-800 px-5 py-3.5 font-bold text-slate-50">
              Comptes bénéficiaires (configurables)
            </div>
            <ul className="divide-y divide-slate-800">
              {data.paymentAccounts.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div>
                    <p className="text-sm font-bold text-slate-50">
                      {a.methodName} — {a.label}
                    </p>
                    <p className="font-mono text-sm text-slate-400">{a.accountNumber}</p>
                    <p className="text-xs text-slate-500">
                      {a.accountHolderName} · {a.country}/{a.currency}
                    </p>
                  </div>
                  <span className={`text-xs font-semibold ${a.isActive ? "text-emerald-600" : "text-slate-500"}`}>
                    {a.isActive ? "Actif" : "Inactif"}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              save({ paymentAccounts: [{ ...newAccount, isActive: true }] }, "Compte ajouté").then(() =>
                setNewAccount({ ...newAccount, label: "", accountNumber: "", instructions: "" }),
              );
            }}
            className="card space-y-3 p-5"
          >
            <h3 className="font-bold text-slate-50">Ajouter un compte</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                className="input"
                value={newAccount.methodCode}
                onChange={(e) => setNewAccount({ ...newAccount, methodCode: e.target.value })}
              >
                {data.paymentMethods.map((m) => (
                  <option key={m.code} value={m.code}>{m.name}</option>
                ))}
              </select>
              <input
                className="input"
                placeholder="Libellé (ex. MTN MoMo — Compte 2)"
                required
                value={newAccount.label}
                onChange={(e) => setNewAccount({ ...newAccount, label: e.target.value })}
              />
              <input
                className="input font-mono"
                placeholder="Numéro Mobile Money"
                required
                value={newAccount.accountNumber}
                onChange={(e) => setNewAccount({ ...newAccount, accountNumber: e.target.value })}
              />
              <input
                className="input"
                placeholder="Nom du bénéficiaire"
                required
                value={newAccount.accountHolderName}
                onChange={(e) => setNewAccount({ ...newAccount, accountHolderName: e.target.value })}
              />
              <select
                className="input"
                value={newAccount.country}
                onChange={(e) => setNewAccount({ ...newAccount, country: e.target.value })}
              >
                {["RW", "KE", "TZ", "UG", "CD", "GH", "CI", "SN"].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                className="input"
                value={newAccount.currency}
                onChange={(e) => setNewAccount({ ...newAccount, currency: e.target.value })}
              >
                {["RWF", "KES", "TZS", "UGX", "GHS", "XAF", "XOF"].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <textarea
              className="input"
              rows={2}
              placeholder="Instructions affichées au client…"
              value={newAccount.instructions}
              onChange={(e) => setNewAccount({ ...newAccount, instructions: e.target.value })}
            />
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Ajouter
            </button>
          </form>
        </div>
      )}

      {/* ===== Réseaux ===== */}
      {tab === "networks" && data && (
        <div className="card space-y-3 p-5">
          <h2 className="font-bold text-slate-50">Réseaux blockchain</h2>
          <p className="text-xs text-slate-400">
            Nombre de confirmations requis avant clôture automatique d&apos;une commande.
          </p>
          <div className="space-y-2">
            {data.networks.map((n) => (
              <div key={n.code} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 p-3">
                <span className="w-24 text-sm font-bold text-slate-50">{n.code}</span>
                <span className="flex-1 text-xs text-slate-400">{n.name}</span>
                <label className="flex items-center gap-1.5 text-xs text-slate-400">
                  Confirmations :
                  <input
                    type="number"
                    min={1}
                    max={500}
                    className="input w-20"
                    value={n.confirmationsRequired}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      const next = data.networks.map((x) =>
                        x.code === n.code ? { ...x, confirmationsRequired: v } : x,
                      );
                      setData({ ...data, networks: next });
                    }}
                  />
                </label>
                <span className={`text-xs font-semibold ${n.isActive ? "text-emerald-600" : "text-slate-500"}`}>
                  {n.isActive ? "Actif" : "Inactif"}
                </span>
              </div>
            ))}
          </div>
          <button
            disabled={busy}
            onClick={() =>
              save(
                {
                  networks: data.networks.map((n) => ({
                    code: n.code,
                    confirmationsRequired: n.confirmationsRequired,
                    isActive: n.isActive,
                  })),
                },
                "Réseaux mis à jour",
              )
            }
            className="btn-primary"
          >
            {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Enregistrer
          </button>

          {/* Adresses de dépôt (VENTE crypto → MoMo) */}
          <div className="mt-6 border-t border-slate-800 pt-5">
            <h3 className="font-bold text-slate-50">Adresses de dépôt plateforme (VENTE)</h3>
            <p className="mt-1 text-xs text-slate-400">
              Adresse vers laquelle les clients envoient leur crypto pour vendre. Une seule adresse
              active par réseau — modifiez-la uniquement après contrôle de l&apos;adresse du wallet
              opérateur (perte de fonds garantie en cas d&apos;erreur).
            </p>
            <div className="mt-3 space-y-2">
              {data.networks.map((n) => {
                const edit = depositEdits[n.code] ?? { address: "", label: "", isActive: false };
                return (
                  <div
                    key={`dep-${n.code}`}
                    className="rounded-xl border border-slate-800 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-24 text-sm font-bold text-slate-50">{n.code}</span>
                      <input
                        className="input flex-1 font-mono text-xs"
                        placeholder="Adresse de dépôt (26 à 200 caractères)"
                        value={edit.address}
                        onChange={(e) =>
                          setDepositEdits({
                            ...depositEdits,
                            [n.code]: { ...edit, address: e.target.value },
                          })
                        }
                        spellCheck={false}
                      />
                      <input
                        className="input w-40 text-xs"
                        placeholder="Libellé (ex. Hot wallet)"
                        value={edit.label}
                        onChange={(e) =>
                          setDepositEdits({
                            ...depositEdits,
                            [n.code]: { ...edit, label: e.target.value },
                          })
                        }
                      />
                      {edit.id && (
                        <label className="flex items-center gap-1.5 text-xs text-slate-400">
                          <input
                            type="checkbox"
                            checked={edit.isActive}
                            onChange={(e) =>
                              setDepositEdits({
                                ...depositEdits,
                                [n.code]: { ...edit, isActive: e.target.checked },
                              })
                            }
                          />
                          Active
                        </label>
                      )}
                    </div>
                    {edit.id && edit.address && (
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        Actuellement : <span className="font-mono">{edit.address.slice(0, 28)}…</span>
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            <button
              disabled={busy}
              onClick={() => {
                const payload = Object.entries(depositEdits)
                  .map(([networkCode, e]) => ({ networkCode, ...e }))
                  .filter((e) => e.address.trim().length >= 26)
                  .map((e) => ({
                    id: e.id,
                    networkCode: e.networkCode,
                    address: e.address.trim(),
                    label: e.label.trim() || undefined,
                    isActive: e.isActive,
                  }));
                if (payload.length === 0) {
                  setError("Renseignez au moins une adresse valide (26 caractères minimum)");
                  return;
                }
                save({ depositAddresses: payload }, "Adresses de dépôt mises à jour");
              }}
              className="btn-primary mt-3"
            >
              {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Enregistrer les adresses
            </button>
          </div>
        </div>
      )}

      {/* ===== CANAUX (PawaPay / WhatsApp / Push) ===== */}
      {tab === "channels" && data && (
        <div className="card space-y-4 p-5">
          <h2 className="font-bold text-slate-50">Canaux de notification et de paiement</h2>
          <p className="text-xs text-slate-400">
            Activation par canal — les secrets (jetons provider) vivent uniquement dans les
            variables d&apos;environnement du serveur, jamais dans la base ni le navigateur.
          </p>
          {(
            [
              {
                key: "pawapayEnabled" as const,
                title: "PawaPay (Mobile Money)",
                desc: "Paiement push : le client valide le débit sur son téléphone, le webhook re-vérifie le statut côté provider avant tout effet.",
                st: data.channels.pawapay,
              },
              {
                key: "whatsappEnabled" as const,
                title: "WhatsApp (Meta Cloud API)",
                desc:
                  "Modèles approuvés requis — templates : " +
                  (data.channels.whatsapp.templates.join(", ") || "aucun"),
                st: data.channels.whatsapp,
              },
              {
                key: "pushEnabled" as const,
                title: "Push mobile (Firebase Cloud Messaging)",
                desc: `Jetons d'appareils actifs : ${data.channels.push.activeTokens} — envois best-effort vers l'APK.`,
                st: data.channels.push,
              },
            ]
          ).map((c) => (
            <div
              key={c.key}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-50">{c.title}</p>
                <p className="text-xs text-slate-400">{c.desc}</p>
                <p className="mt-1 text-[11px] font-bold">
                  <span className={c.st.configured ? "text-emerald-400" : "text-orange-400"}>
                    {c.st.configured ? "● Configuré (variables OK)" : "● Variables manquantes"}
                  </span>
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={chForm[c.key]}
                disabled={busy || !c.st.configured}
                onClick={() =>
                  save({ channels: { ...chForm, [c.key]: !chForm[c.key] } }, "Canal mis à jour")
                }
                className={`relative h-7 w-14 shrink-0 rounded-full transition ${
                  chForm[c.key] ? "bg-emerald-500" : "bg-slate-600"
                } ${!c.st.configured ? "opacity-50" : ""}`}
              >
                <span
                  className={`absolute top-1 h-5 w-5 rounded-full bg-white transition ${
                    chForm[c.key] ? "left-8" : "left-1"
                  }`}
                />
              </button>
            </div>
          ))}
          <button
            onClick={() => save({ channels: chForm }, "Canaux enregistrés")}
            disabled={busy}
            className="btn-primary"
          >
            {busy && <Spinner className="h-4 w-4 text-white" />}
            Enregistrer l&apos;état des canaux
          </button>
        </div>
      )}

      {/* ===== 2FA ===== */}
      {tab === "2fa" && (
        <div className="card max-w-xl space-y-4 p-5">
          <h2 className="flex items-center gap-2 font-bold text-slate-50">
            <KeyRound size={18} /> Authentification à deux facteurs (TOTP)
          </h2>
          <p className="text-sm text-slate-400">
            Obligatoire pour toutes les actions sensibles du back-office (validation de paiement,
            envois crypto, paramètres, remboursements).
          </p>

          {!setup ? (
            <div className="space-y-3">
              <p className="rounded-xl bg-slate-800/60 p-3 text-sm text-slate-400">
                Étape 1 : générez un QR code et scannez-le avec Google Authenticator, Authy ou 1Password.
              </p>
              <button onClick={start2fa} disabled={busy} className="btn-primary">
                {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Générer le QR code 2FA
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-accent-200 bg-accent-50/50 p-4 space-y-4">
                <p className="text-xs font-bold uppercase tracking-wide text-accent-400">
                  Étape 2 — scannez ce QR code avec Google Authenticator
                </p>
                {setup.qrDataUrl && (
                  <div className="flex justify-center">
                    <div className="rounded-2xl border border-slate-700 bg-slate-900 p-3 shadow-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={setup.qrDataUrl}
                        alt="QR code 2FA à scanner dans Google Authenticator"
                        width={220}
                        height={220}
                        className="h-[220px] w-[220px] rounded-lg"
                      />
                    </div>
                  </div>
                )}
                <div className="border-t border-accent-200/70 pt-3">
                  <p className="text-[11px] font-medium text-slate-400">
                    Ou saisissez la clé manuellement (si vous ne pouvez pas scanner) :
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <code className="flex-1 break-all rounded-lg bg-slate-900/80 px-2.5 py-1.5 font-mono text-xs font-bold text-slate-50">
                      {setup.secret}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(setup.secret);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      }}
                      className="btn-secondary px-2.5 py-1.5 text-xs"
                    >
                      {copied ? <CheckCircle2 size={13} className="text-emerald-600" /> : <Copy size={13} />}
                    </button>
                  </div>
                </div>
              </div>
              <form onSubmit={enable2fa} className="space-y-3">
                <div>
                  <label className="label">Étape 3 — code à 6 chiffres affiché dans l&apos;application</label>
                  <input
                    className="input text-center font-mono text-lg tracking-[0.4em]"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCodeLocal(e.target.value.replace(/\D/g, ""))}
                    placeholder="••••••"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || totpCode.length !== 6}
                  className="btn-primary w-full"
                >
                  {busy ? <Spinner className="h-4 w-4 text-white" /> : null} Activer la 2FA
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
