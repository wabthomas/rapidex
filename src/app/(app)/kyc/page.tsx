"use client";

import { useEffect, useState } from "react";
import { IdCard, ShieldCheck, Upload } from "lucide-react";
import { api, RequestError } from "@/lib/api-client";
import { Alert, LoadingBlock, Spinner, Toast } from "@/components/ui";

interface Me {
  user: { kyc_status: string };
}

const DOC_TYPES = [
  { id: "NATIONAL_ID", label: "Carte nationale d'identité" },
  { id: "PASSPORT", label: "Passeport" },
  { id: "DRIVER_LICENSE", label: "Permis de conduire" },
  { id: "VOTER_CARD", label: "Carte de voter" },
];

export default function KycPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [form, setForm] = useState({ documentType: "NATIONAL_ID", documentNumber: "", country: "RW" });
  const [front, setFront] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [frontPreview, setFrontPreview] = useState<string | null>(null);
  const [selfiePreview, setSelfiePreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    api.get<Me>("/api/me").then(setMe).catch((e) => setError(e.message));
  }, []);

  function pick(kind: "front" | "selfie", file: File | null) {
    const url = file ? URL.createObjectURL(file) : null;
    if (kind === "front") {
      setFrontPreview((old) => (old ? URL.revokeObjectURL(old) as unknown as string : null));
      setFront(file);
      setFrontPreview(url);
    } else {
      setSelfiePreview((old) => (old ? URL.revokeObjectURL(old) as unknown as string : null));
      setSelfie(file);
      setSelfiePreview(url);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!front || !selfie) {
      setError("Photo de la pièce d'identité et selfie requis");
      return;
    }
    const fd = new FormData();
    fd.append("documentType", form.documentType);
    fd.append("documentNumber", form.documentNumber);
    fd.append("country", form.country);
    fd.append("documentFront", front);
    fd.append("selfie", selfie);
    setLoading(true);
    try {
      await api.form("/api/kyc", fd);
      setToast("Documents transmis — vérification en cours");
      setMe({ user: { kyc_status: "PENDING" } });
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Soumission impossible");
    } finally {
      setLoading(false);
    }
  }

  if (!me && !error) return <LoadingBlock />;
  const status = me?.user.kyc_status ?? "NOT_REQUIRED";

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Toast message={toast} onClose={() => setToast(null)} />
      <div className="flex items-center gap-3">
        <IdCard size={26} className="text-accent-600" />
        <div>
          <h1 className="text-2xl font-black text-slate-50">Vérification d&apos;identité</h1>
          <p className="text-sm text-slate-400">Requise au-delà de 1 000 000 RWF de commandes.</p>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {status === "APPROVED" ? (
        <div className="card border-t-4 border-t-emerald-500 p-6 text-center">
          <ShieldCheck size={40} className="mx-auto text-emerald-500" />
          <p className="mt-3 font-bold text-slate-50">Identité vérifiée ✓</p>
          <p className="mt-1 text-sm text-slate-400">Votre compte est pleinement habilité.</p>
        </div>
      ) : status === "PENDING" ? (
        <div className="card border-t-4 border-t-orange-500 p-6 text-center">
          <p className="font-bold text-orange-300">Vérification en cours</p>
          <p className="mt-1 text-sm text-slate-400">
            Nos agents examinent vos documents. Vous serez notifié de la décision.
          </p>
        </div>
      ) : (
        <form onSubmit={submit} className="card space-y-4 p-5">
          <div>
            <label className="label" htmlFor="docType">Type de document</label>
            <select
              id="docType"
              className="input"
              value={form.documentType}
              onChange={(e) => setForm({ ...form, documentType: e.target.value })}
            >
              {DOC_TYPES.map((d) => (
                <option key={d.id} value={d.id}>{d.label}</option>
              ))}
            </select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="docNum">Numéro du document</label>
              <input
                id="docNum"
                required
                minLength={4}
                className="input"
                value={form.documentNumber}
                onChange={(e) => setForm({ ...form, documentNumber: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="country">Pays</label>
              <select
                id="country"
                className="input"
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
              >
                <option value="RW">Rwanda 🇷🇼</option>
                <option value="KE">Kenya 🇰🇪</option>
                <option value="TZ">Tanzania 🇹🇿</option>
                <option value="UG">Uganda 🇺🇬</option>
                <option value="CD">RDC 🇨🇩</option>
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Photo de la pièce d&apos;identité</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="input"
                onChange={(e) => pick("front", e.target.files?.[0] ?? null)}
              />
              {frontPreview && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={frontPreview} alt="Aperçu pièce" className="mt-2 max-h-40 rounded-lg border object-contain" />
              )}
            </div>
            <div>
              <label className="label">Selfie avec le document</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="input"
                onChange={(e) => pick("selfie", e.target.files?.[0] ?? null)}
              />
              {selfiePreview && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={selfiePreview} alt="Aperçu selfie" className="mt-2 max-h-40 rounded-lg border object-contain" />
              )}
            </div>
          </div>

          <p className="rounded-xl bg-slate-800/60 p-3 text-xs text-slate-400">
            Vos documents sont stockés dans un espace privé et visibles uniquement par nos agents
            de vérification. JPG, PNG ou WEBP · 5 Mo max.
          </p>

          <button type="submit" disabled={loading} className="btn-primary w-full">
            {loading ? <Spinner className="h-4 w-4 text-white" /> : <Upload size={16} />}
            Soumettre pour vérification
          </button>
        </form>
      )}
    </div>
  );
}
