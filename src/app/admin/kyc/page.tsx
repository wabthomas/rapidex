"use client";

import { useCallback, useEffect, useState } from "react";
import { IdCard, CheckCircle2, XCircle } from "lucide-react";
import { api as client, RequestError as RE, fmtDate as fd } from "@/lib/api-client";
import { LoadingBlock, Alert, Spinner, Toast } from "@/components/ui";

interface KycItem {
  id: string;
  document_type: string;
  document_number: string;
  country: string;
  status: string;
  submitted_at: string;
  users: { id: string; email: string; full_name: string | null };
}

export default function AdminKycPage() {
  const [items, setItems] = useState<KycItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(() => {
    client
      .get<{ items: KycItem[] }>("/api/admin/queues?kind=kyc")
      .then((r) => setItems(r.items))
      .catch((e) => setError(e instanceof RE ? e.message : "Chargement impossible"));
  }, []);

  useEffect(load, [load]);

  async function decide(id: string, decision: "APPROVED" | "REJECTED") {
    setBusy(true);
    setError(null);
    try {
      await client.post(`/api/admin/kyc/${id}/decision`, {
        decision,
        reason: decision === "REJECTED" ? reason : undefined,
      });
      setToast(decision === "APPROVED" ? "Identité approuvée" : "Dossier rejeté");
      setRejectId(null);
      setReason("");
      load();
    } catch (e) {
      setError(e instanceof RE ? e.message : "Décision impossible");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Toast message={toast} onClose={() => setToast(null)} />
      <div className="flex items-center gap-3">
        <IdCard size={26} className="text-accent-600" />
        <div>
          <h1 className="text-2xl font-black text-slate-50">Vérifications d&apos;identité</h1>
          <p className="text-sm text-slate-400">Dossiers KYC en attente d&apos;examen.</p>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {!items ? (
        <LoadingBlock />
      ) : items.length === 0 ? (
        <div className="card px-5 py-12 text-center text-sm text-slate-400">
          Aucun dossier KYC en attente ✓
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((k) => (
            <div key={k.id} className="card p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-slate-50">{k.users.full_name ?? k.users.email}</p>
                  <p className="text-xs text-slate-400">{k.users.email}</p>
                </div>
                <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-300">
                  EN ATTENTE
                </span>
              </div>
              <dl className="mt-3 space-y-1 text-sm">
                <div className="flex justify-between"><dt className="text-slate-400">Document</dt><dd className="font-medium">{k.document_type}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Numéro</dt><dd className="font-mono">{k.document_number}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Pays</dt><dd>{k.country}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Soumis le</dt><dd>{fd(k.submitted_at)}</dd></div>
              </dl>
              {/* Documents stockés en bucket privé — ouverture côté serveur à venir dans la V2 admin */}
              <div className="mt-4 flex gap-2">
                <button
                  disabled={busy}
                  onClick={() => decide(k.id, "APPROVED")}
                  className="btn-primary flex-1 bg-emerald-600 hover:bg-emerald-500/150"
                >
                  {busy ? <Spinner className="h-4 w-4 text-white" /> : <CheckCircle2 size={15} />}
                  Approuver
                </button>
                <button
                  onClick={() => setRejectId(rejectId === k.id ? null : k.id)}
                  className="btn-danger flex-1"
                >
                  <XCircle size={15} /> Rejeter
                </button>
              </div>
              {rejectId === k.id && (
                <div className="mt-3 space-y-2">
                  <textarea
                    className="input"
                    rows={2}
                    placeholder="Motif du rejet (obligatoire)…"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <button
                    disabled={busy || reason.trim().length < 5}
                    onClick={() => decide(k.id, "REJECTED")}
                    className="btn-danger w-full"
                  >
                    Confirmer le rejet
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="text-center text-xs text-slate-500">
        Les documents sont stockés dans le bucket privé kyc-documents (jamais public).
      </p>
    </div>
  );
}
