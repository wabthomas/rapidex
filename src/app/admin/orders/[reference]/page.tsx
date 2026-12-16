"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  MessageSquareWarning,
  Flag,
  Send,
  ExternalLink,
  Copy,
} from "lucide-react";
import { api as apiClient, fmtDate as fd, fmtFiat as ff, fmtCrypto as fc, RequestError as RE } from "@/lib/api-client";
import { Alert, LoadingBlock, StatusBadge, Spinner, Toast } from "@/components/ui";

interface Dossier {
  order: {
    reference: string;
    status: string;
    cryptoAmount: string;
    cryptoReceived: string;
    walletAddress: string;
    fiatCurrency: string;
    rate: string;
    feeAmount: string;
    totalFiatAmount: string;
    paymentDeadline: string | null;
    createdAt: string;
    receivedAt: string | null;
    completedAt: string | null;
  };
  crypto: { symbol: string; name: string } | null;
  network: { code: string; name: string; explorerBaseUrl: string; confirmationsRequired: number } | null;
  user: { id: string; email: string; full_name: string | null; phone: string | null; country: string | null; kyc_status: string } | null;
  submission: {
    id: string;
    senderNumber: string;
    senderName: string | null;
    transactionReference: string;
    paidAt: string;
    declaredAmount: string;
    currency: string;
    status: string;
    submittedAt: string;
  } | null;
  declaredTotal: number;
  proofUrl: string | null;
  proofs: { id: string; contentType: string; sizeBytes: number; sha256: string; createdAt: string }[];
  verifications: { id: string; level: string; decision: string; justification: string; amountReceived: string | null; verifiedReference: string | null; createdAt: string }[];
  transfers: { id: string; quantity: string; fromAddress: string; toAddress: string; txid: string; status: string; confirmations: number; requiredConfirmations: number; sentAt: string }[];
  history: { fromStatus: string | null; toStatus: string; actorRole: string; comment: string | null; createdAt: string }[];
  allowedTransitions: { to: string; permission: string | null; requiresComment: boolean; description: string }[];
}

const DECISIONS = [
  { id: "CONFIRMED", label: "Paiement confirmé" },
  { id: "NOT_FOUND", label: "Paiement introuvable" },
  { id: "AMOUNT_MISMATCH", label: "Montant incorrect" },
  { id: "INCONSISTENT", label: "Informations incohérentes" },
  { id: "SUSPICIOUS", label: "Justificatif suspect" },
  { id: "DUPLICATE", label: "Paiement déjà utilisé" },
  { id: "INFO_REQUESTED", label: "Demande de complément" },
  { id: "REJECTED", label: "Rejet (autre motif)" },
];

export default function AdminOrderDossierPage() {
  const { reference } = useParams<{ reference: string }>();
  const [d, setD] = useState<Dossier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: "success" | "error" } | null>(null);
  const [busy, setBusy] = useState(false);

  // Panneau de décision
  const [action, setAction] = useState<"confirm" | "reject" | "request_info" | "flag_anomaly">("confirm");
  const [decision, setDecision] = useState("CONFIRMED");
  const [level, setLevel] = useState<"DOCUMENTARY" | "FINANCIAL">("FINANCIAL");
  const [justification, setJustification] = useState("");
  const [amountReceived, setAmountReceived] = useState("");
  const [verifiedRef, setVerifiedRef] = useState("");

  // Exécution crypto
  const [transferForm, setTransferForm] = useState({ txid: "", fromAddress: "", toAddress: "", quantity: "" });
  const [trackConf, setTrackConf] = useState("");

  const load = useCallback(async () => {
    try {
      const dossier = await apiClient.get<Dossier>(`/api/admin/orders/${reference}`);
      setD(dossier);
      setAmountReceived(String(dossier.order.totalFiatAmount ?? ""));
      setVerifiedRef(dossier.submission?.transactionReference ?? "");
      setTransferForm((f) => ({
        ...f,
        toAddress: dossier.order.walletAddress,
        quantity: String(dossier.order.cryptoReceived ?? ""),
      }));
    } catch (e) {
      setError(e instanceof RE ? e.message : "Dossier introuvable");
    }
  }, [reference]);

  useEffect(() => {
    load();
  }, [load]);

  function fail(e: unknown) {
    const msg = e instanceof RE ? e.message : "Opération impossible";
    setToast({ msg, kind: "error" });
  }

  async function act(fn: () => Promise<unknown>, successMsg: string) {
    setBusy(true);
    try {
      await fn();
      setToast({ msg: successMsg, kind: "success" });
      setJustification("");
      await load();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!d) return <LoadingBlock label="Chargement du dossier…" />;

  const o = d.order;
  const symbol = d.crypto?.symbol ?? "";
  const transfer = d.transfers[0];
  const isReviewable = o.status === "PAYMENT_UNDER_REVIEW";
  const isSubmitted = o.status === "PAYMENT_SUBMITTED";
  const declared = Number(o.totalFiatAmount);
  const declaredSum = d.declaredTotal;

  return (
    <div className="space-y-5">
      <Toast message={toast?.msg ?? null} kind={toast?.kind} onClose={() => setToast(null)} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/admin/verification" className="rounded-lg p-2 hover:bg-slate-200" aria-label="Retour">
            <ArrowLeft size={18} />
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="font-mono text-xl font-black text-navy-900">{o.reference}</h1>
              <StatusBadge status={o.status} />
            </div>
            <p className="text-sm text-slate-500">
              Créée le {fd(o.createdAt)} · {fmtCryptoLocal(o.cryptoReceived, symbol)}
            </p>
          </div>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* ===== Colonne 1 : dossier ===== */}
        <div className="space-y-5 lg:col-span-2">
          {/* Justificatif original */}
          <section className="card p-5">
            <h2 className="font-bold text-navy-900">Justificatif de paiement (original)</h2>
            {d.proofUrl ? (
              <div className="mt-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={d.proofUrl}
                  alt="Capture du justificatif de paiement"
                  className="max-h-[480px] w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
                />
                <p className="mt-2 break-all font-mono text-[10px] text-slate-400">
                  SHA-256 : {d.proofs[0]?.sha256}
                </p>
              </div>
            ) : (
              <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">
                Aucun justificatif déposé pour le moment.
              </p>
            )}
          </section>

          {/* Déclaré vs attendu */}
          <section className="card p-5">
            <h2 className="font-bold text-navy-900">Comparaison des montants</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-4 text-center">
                <p className="text-xs uppercase tracking-wide text-slate-500">Attendu</p>
                <p className="mt-1 text-lg font-black text-navy-900">{ff(o.totalFiatAmount, o.fiatCurrency)}</p>
              </div>
              <div className="rounded-xl border border-orange-200 bg-orange-50 p-4 text-center">
                <p className="text-xs uppercase tracking-wide text-orange-700">Déclaré client</p>
                <p className="mt-1 text-lg font-black text-orange-800">
                  {ff(declaredSum, o.fiatCurrency)}
                </p>
                {d.submission && (
                  <p className="mt-1 text-[11px] text-orange-700">
                    {d.submission.senderNumber} · réf. {d.submission.transactionReference}
                  </p>
                )}
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center">
                <p className="text-xs uppercase tracking-wide text-emerald-700">Reçu (à confirmer)</p>
                <p className="mt-1 text-lg font-black text-emerald-800">
                  {ff(o.totalFiatAmount, o.fiatCurrency)}
                </p>
                <p className="mt-1 text-[11px] text-emerald-700">vérifié sur le compte MoMo</p>
              </div>
            </div>
            {d.submission && (
              <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className="text-slate-500">Numéro expéditeur</dt><dd className="font-mono font-bold">{d.submission.senderNumber}</dd></div>
                <div><dt className="text-slate-500">Titulaire</dt><dd>{d.submission.senderName ?? "—"}</dd></div>
                <div><dt className="text-slate-500">Référence déclarée</dt><dd className="font-mono font-bold">{d.submission.transactionReference}</dd></div>
                <div><dt className="text-slate-500">Heure du paiement</dt><dd>{fd(d.submission.paidAt)}</dd></div>
                <div><dt className="text-slate-500">Soumis le</dt><dd>{fd(d.submission.submittedAt)}</dd></div>
                <div><dt className="text-slate-500">Statut soumission</dt><dd>{d.submission.status}</dd></div>
              </dl>
            )}
          </section>

          {/* Informations financières vérifiées */}
          {(isReviewable || o.status === "PAYMENT_RECEIVED" || o.status === "REJECTED") && (
            <section className="card p-5">
              <h2 className="font-bold text-navy-900">Vérifications enregistrées</h2>
              {d.verifications.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Aucune vérification pour l&apos;instant.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {d.verifications.map((v) => (
                    <li key={v.id} className="rounded-xl border border-slate-100 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={`text-xs font-bold uppercase ${v.decision === "CONFIRMED" ? "text-emerald-600" : v.decision === "INFO_REQUESTED" ? "text-orange-600" : "text-red-600"}`}>
                          {v.level} · {v.decision}
                        </span>
                        <span className="text-xs text-slate-400">{fd(v.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-sm text-slate-700">{v.justification}</p>
                      {v.amountReceived && (
                        <p className="mt-1 text-xs font-semibold text-emerald-700">
                          Reçu : {ff(v.amountReceived, o.fiatCurrency)}
                          {v.verifiedReference ? ` · réf. ${v.verifiedReference}` : ""}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Historique */}
          <section className="card p-5">
            <h2 className="font-bold text-navy-900">Historique des statuts</h2>
            <ol className="mt-3 space-y-3 border-l-2 border-slate-100 pl-4">
              {d.history.map((h, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[23px] top-1.5 h-2.5 w-2.5 rounded-full bg-accent-500" />
                  <p className="text-sm font-semibold text-navy-900">
                    {h.fromStatus ?? "INIT"} → {h.toStatus}
                  </p>
                  <p className="text-xs text-slate-500">{fd(h.createdAt)} · {h.actorRole}</p>
                  {h.comment && <p className="mt-0.5 text-xs italic text-slate-600">« {h.comment} »</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>

        {/* ===== Colonne 2 : actions ===== */}
        <div className="space-y-5">
          {/* Infos commande */}
          <section className="card p-5 text-sm">
            <h2 className="font-bold text-navy-900">Commande</h2>
            <dl className="mt-3 space-y-2">
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Client</dt><dd className="truncate font-medium">{d.user?.full_name ?? d.user?.email}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Email</dt><dd className="truncate text-xs">{d.user?.email}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">KYC</dt><dd className={`font-semibold ${d.user?.kyc_status === "APPROVED" ? "text-emerald-600" : "text-slate-600"}`}>{d.user?.kyc_status}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Montant</dt><dd className="font-bold">{fmtCryptoLocal(o.cryptoAmount, symbol)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Total dû</dt><dd className="font-black text-accent-600">{ff(o.totalFiatAmount, o.fiatCurrency)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Taux</dt><dd>{Number(o.rate).toLocaleString("fr-FR")}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Frais</dt><dd>{ff(o.feeAmount, o.fiatCurrency)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Réseau</dt><dd>{d.network?.name} ({d.network?.code})</dd></div>
              <div className="flex justify-between gap-2">
                <dt className="shrink-0 text-slate-500">Adresse</dt>
                <dd className="flex items-center gap-1">
                  <span className="max-w-[140px] truncate font-mono text-[11px]">{o.walletAddress}</span>
                  <button onClick={() => navigator.clipboard.writeText(o.walletAddress)} className="text-slate-400 hover:text-accent-600" aria-label="Copier">
                    <Copy size={12} />
                  </button>
                </dd>
              </div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Échéance</dt><dd>{fd(o.paymentDeadline)}</dd></div>
            </dl>
          </section>

          {/* --- Action : ouvrir la vérification --- */}
          {isSubmitted && (
            <section className="card border-t-4 border-t-accent-500 p-5">
              <h2 className="font-bold text-navy-900">Dossier reçu</h2>
              <p className="mt-1 text-sm text-slate-600">
                Ouvrez le dossier pour enregistrer les vérifications documentaire puis financière.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  act(
                    () => apiClient.post(`/api/admin/orders/${o.reference}/review`),
                    "Dossier ouvert — vérification en cours",
                  )
                }
                className="btn-primary mt-4 w-full"
              >
                {busy ? <Spinner className="h-4 w-4 text-white" /> : <ShieldIcon />}
                Ouvrir la vérification
              </button>
            </section>
          )}

          {/* --- Décisions de vérification --- */}
          {(isReviewable || (isSubmitted && false)) && (
            <section className="card border-t-4 border-t-cyan-500 p-5">
              <h2 className="font-bold text-navy-900">Décision de vérification</h2>

              <div className="mt-3">
                <label className="label">Action</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "confirm", label: "Confirmer", icon: CheckCircle2, cls: "border-emerald-300 bg-emerald-50 text-emerald-800" },
                    { id: "reject", label: "Rejeter", icon: XCircle, cls: "border-red-300 bg-red-50 text-red-800" },
                    { id: "request_info", label: "Complément", icon: MessageSquareWarning, cls: "border-orange-300 bg-orange-50 text-orange-800" },
                    { id: "flag_anomaly", label: "Anomalie", icon: Flag, cls: "border-rose-300 bg-rose-50 text-rose-800" },
                  ].map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setAction(a.id as typeof action);
                        setDecision(
                          a.id === "confirm" ? "CONFIRMED" :
                          a.id === "reject" ? "NOT_FOUND" :
                          a.id === "request_info" ? "INFO_REQUESTED" : "SUSPICIOUS",
                        );
                        setLevel(a.id === "confirm" ? "FINANCIAL" : "DOCUMENTARY");
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 text-xs font-bold ${
                        action === a.id ? a.cls : "border-slate-200 bg-white text-slate-500"
                      }`}
                    >
                      <a.icon size={14} /> {a.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Niveau</label>
                  <select className="input" value={level} onChange={(e) => setLevel(e.target.value as typeof level)}>
                    <option value="DOCUMENTARY">Documentaire</option>
                    <option value="FINANCIAL">Financier</option>
                  </select>
                </div>
                <div>
                  <label className="label">Décision</label>
                  <select className="input" value={decision} onChange={(e) => setDecision(e.target.value)}>
                    {DECISIONS.map((x) => (
                      <option key={x.id} value={x.id}>{x.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {action === "confirm" && (
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="label">Montant réellement reçu ({o.fiatCurrency}) *</label>
                    <input
                      className="input"
                      inputMode="decimal"
                      value={amountReceived}
                      onChange={(e) => setAmountReceived(e.target.value.replace(/[^\d.]/g, ""))}
                    />
                    {Number(amountReceived) < declared && (
                      <p className="mt-1 text-xs text-red-600">
                        Inférieur au montant attendu — utilisez « Montant incorrect ».
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="label">Référence Mobile Money vérifiée *</label>
                    <input
                      className="input font-mono"
                      value={verifiedRef}
                      onChange={(e) => setVerifiedRef(e.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="mt-3">
                <label className="label">Justification * (obligatoire)</label>
                <textarea
                  className="input"
                  rows={3}
                  minLength={5}
                  placeholder="Détaillez le contrôle effectué : montant vu sur le compte, référence, cohérence…"
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                />
              </div>

              <button
                disabled={busy || justification.trim().length < 5}
                onClick={() =>
                  act(
                    () =>
                      apiClient.post(`/api/admin/orders/${o.reference}/verification`, {
                        action,
                        level,
                        decision,
                        justification: justification.trim(),
                        amountReceived: action === "confirm" ? String(amountReceived).replace(",", ".").trim() : undefined,
                        verifiedReference: action === "confirm" && verifiedRef.trim() ? verifiedRef.trim() : undefined,
                      }),
                    "Décision enregistrée",
                  )
                }
                className="btn-primary mt-4 w-full"
              >
                {busy && <Spinner className="h-4 w-4 text-white" />}
                Enregistrer la décision
              </button>
              <p className="mt-2 text-[11px] text-slate-400">
                Code 2FA requis (en-tête automatique). Toute décision est historisée et auditable.
              </p>
            </section>
          )}

          {/* --- Exécution crypto --- */}
          {o.status === "PAYMENT_RECEIVED" && (
            <section className="card border-t-4 border-t-emerald-500 p-5">
              <h2 className="font-bold text-navy-900">Paiement confirmé ✓</h2>
              <p className="mt-1 text-sm text-slate-600">
                Fonds reçus. Autorisez l&apos;exécution du transfert.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  act(
                    () => apiClient.post(`/api/admin/orders/${o.reference}/processing`),
                    "Exécution démarrée",
                  )
                }
                className="btn-accent mt-4 w-full"
              >
                {busy && <Spinner className="h-4 w-4 text-white" />}
                <Send size={15} /> Démarrer l&apos;exécution
              </button>
            </section>
          )}

          {o.status === "CRYPTO_PROCESSING" && (
            <section className="card border-t-4 border-t-indigo-500 p-5">
              <h2 className="font-bold text-navy-900">Enregistrer le transfert</h2>
              <p className="mt-1 text-xs text-slate-500">
                Effectuez le transfert depuis votre wallet opérateur, puis renseignez le TXID.
              </p>
              <div className="mt-3 space-y-3">
                <div>
                  <label className="label">TXID (hash de transaction) *</label>
                  <input
                    className="input font-mono text-xs"
                    placeholder="Hash de la transaction diffusée"
                    value={transferForm.txid}
                    onChange={(e) => setTransferForm({ ...transferForm, txid: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Adresse expéditrice *</label>
                  <input
                    className="input font-mono text-xs"
                    value={transferForm.fromAddress}
                    onChange={(e) => setTransferForm({ ...transferForm, fromAddress: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Adresse destinataire (pré-remplie)</label>
                  <input
                    className="input font-mono text-xs"
                    value={transferForm.toAddress}
                    onChange={(e) => setTransferForm({ ...transferForm, toAddress: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Quantité ({symbol}) *</label>
                  <input
                    className="input"
                    value={transferForm.quantity}
                    onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })}
                  />
                </div>
              </div>
              <button
                disabled={busy || !transferForm.txid || !transferForm.fromAddress}
                onClick={() =>
                  act(
                    () =>
                      apiClient.post(`/api/admin/orders/${o.reference}/transfer`, {
                        ...transferForm,
                        quantity: String(transferForm.quantity).replace(",", ".").trim(),
                      }),
                    "Transfert enregistré — crypto diffusée",
                  )
                }
                className="btn-primary mt-4 w-full"
              >
                {busy && <Spinner className="h-4 w-4 text-white" />}
                Enregistrer et marquer comme diffusé
              </button>
            </section>
          )}

          {(o.status === "CRYPTO_BROADCAST" || o.status === "BLOCKCHAIN_CONFIRMING") && transfer && (
            <section className="card border-t-4 border-t-violet-500 p-5">
              <h2 className="font-bold text-navy-900">Suivi blockchain</h2>
              <dl className="mt-3 space-y-2 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500">TXID</dt>
                  <dd className="flex items-center gap-1">
                    <a href={`${d.network?.explorerBaseUrl}${transfer.txid}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 font-mono text-xs font-bold text-accent-600 hover:underline">
                      {transfer.txid.slice(0, 12)}… <ExternalLink size={11} />
                    </a>
                  </dd>
                </div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Confirmations</dt><dd className="font-bold">{transfer.confirmations} / {transfer.requiredConfirmations}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Envoyée le</dt><dd>{fd(transfer.sentAt)}</dd></div>
              </dl>
              <div className="mt-3 flex gap-2">
                <input
                  className="input"
                  inputMode="numeric"
                  placeholder="Nb confirmations"
                  value={trackConf}
                  onChange={(e) => setTrackConf(e.target.value.replace(/\D/g, ""))}
                />
                <button
                  disabled={busy || trackConf === ""}
                  onClick={() =>
                    act(
                      () =>
                        apiClient.post(`/api/admin/orders/${o.reference}/track`, {
                          confirmations: Number(trackConf),
                        }),
                      Number(trackConf) >= transfer.requiredConfirmations
                        ? "Confirmations atteintes — commande terminée"
                        : "Confirmations mises à jour",
                    )
                  }
                  className="btn-primary shrink-0"
                >
                  {busy ? <Spinner className="h-4 w-4 text-white" /> : "Mettre à jour"}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                Saisissez le nombre de confirmations observé sur l&apos;explorateur.
              </p>
            </section>
          )}

          {transfer && (o.status === "COMPLETED" || o.status === "BLOCKCHAIN_CONFIRMING") && (
            <section className="card border-t-4 border-t-green-500 p-5 text-sm">
              <h2 className="font-bold text-navy-900">Transfert</h2>
              <dl className="mt-3 space-y-1.5">
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Quantité</dt><dd className="font-bold">{fmtCryptoLocal(transfer.quantity, symbol)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Statut</dt><dd className="font-semibold">{transfer.status}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-slate-500">Confirmations</dt><dd>{transfer.confirmations} / {transfer.requiredConfirmations}</dd></div>
              </dl>
            </section>
          )}

          {/* Transitions possibles (info) */}
          <section className="card p-5">
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Transitions autorisées depuis {o.status}
            </h2>
            <ul className="mt-2 space-y-1.5">
              {d.allowedTransitions.map((t) => (
                <li key={t.to} className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <span className="font-bold text-navy-800">→ {t.to}</span>
                  {t.permission && <span className="text-slate-400"> · {t.permission}</span>}
                  {t.requiresComment && <span className="text-orange-600"> · commentaire requis</span>}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function ShieldIcon() {
  return <CheckCircle2 size={15} />;
}

function fmtCryptoLocal(amount: string, symbol: string) {
  return fc(amount, symbol);
}
