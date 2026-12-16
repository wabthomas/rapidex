"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import {
  Copy,
  CheckCircle2,
  Clock,
  ExternalLink,
  Upload,
  ShieldAlert,
  FileText,
  Printer,
} from "lucide-react";
import { api, fmtDate, fmtCrypto, fmtFiat, RequestError } from "@/lib/api-client";
import { Alert, LoadingBlock, StatusBadge, Spinner, Toast } from "@/components/ui";
import {
  CLIENT_STEPS,
  clientStepIndex,
  isDisputed,
  isRejectedFamily,
  STATUS_LABELS,
  type OrderStatus,
} from "@/lib/domain/status";

interface Detail {
  pawapayEnabled: boolean;
  order: {
    reference: string;
    status: OrderStatus;
    side: "BUY" | "SELL";
    cryptoAmount: string;
    cryptoReceived: string;
    walletAddress: string;
    walletAddressConfirmed: boolean;
    fiatCurrency: string;
    rate: string;
    feeAmount: string;
    totalFiatAmount: string;
    paymentDeadline: string | null;
    receivedAt: string | null;
    completedAt: string | null;
    createdAt: string;
    metadata: Record<string, unknown>;
    payoutMomoNumber: string | null;
    payoutMomoOperator: string | null;
    depositTxid: string | null;
    depositAmount: string | null;
    rateExpiresAt: string | null;
  };
  crypto: { symbol: string; name: string } | null;
  network: {
    code: string;
    name: string;
    explorerBaseUrl: string;
    confirmationsRequired: number;
  } | null;
  paymentAccount: {
    label: string;
    accountNumber: string;
    accountHolderName: string;
    currency: string;
    instructions: string | null;
    methodCode: string;
    methodName: string;
  } | null;
  history: { fromStatus: string | null; toStatus: string; actorRole: string; comment: string | null; createdAt: string }[];
  submission: {
    senderNumber: string;
    senderName: string | null;
    transactionReference: string;
    paidAt: string;
    declaredAmount: string;
    currency: string;
    status: string;
    submittedAt: string;
  } | null;
  proofs: { id: string; contentType: string; sizeBytes: number }[];
  proofUrl: string | null;
  verifications: { level: string; decision: string; justification: string; amountReceived: string | null; createdAt: string }[];
  transfers: {
    quantity: string;
    fromAddress: string;
    toAddress: string;
    txid: string;
    status: string;
    confirmations: number;
    requiredConfirmations: number;
    sentAt: string;
    explorerUrl: string | null;
  }[];
  disputes: { id: string; reason: string; status: string; createdAt: string }[];
  refunds: { id: string; amount: string; currency: string; status: string; momoReference: string | null }[];
  payouts: {
    amountFiat: string;
    currency: string;
    momoNumber: string;
    momoOperator: string;
    momoReference: string;
    status: string;
    sentAt: string | null;
    confirmedAt: string | null;
  }[];
}

interface PawapayDeposit {
  depositId: string;
  status: string;
  amount: string;
  currency: string;
  phoneNumber: string;
  provider: string | null;
  providerTransactionId: string | null;
  failureReason: Record<string, unknown> | null;
  requestedAt: string;
  completedAt: string | null;
}

const PP_PENDING_STATUSES = ["INITIATED", "ACCEPTED", "SUBMITTED"];
const PP_STATUS_LABELS: Record<string, string> = {
  INITIATED: "Demande enregistrée…",
  ACCEPTED: "En attente de validation sur votre téléphone",
  SUBMITTED: "Transmission à l'opérateur…",
  COMPLETED: "Paiement reçu — en attente de vérification MGX",
  FAILED: "Paiement échoué",
  REJECTED: "Demande refusée",
  NOT_FOUND: "Paiement introuvable",
};

function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
        } catch {
          /* fallback */
          const ta = document.createElement("textarea");
          ta.value = value;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:bg-slate-800/60"
    >
      {copied ? <CheckCircle2 size={13} className="text-emerald-600" /> : <Copy size={13} />}
      {copied ? "Copié !" : (label ?? "Copier")}
    </button>
  );
}

function Countdown({ deadline }: { deadline: string }) {
  const [, force] = useState(0);
  useEffect(() => {
    const t = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const ms = new Date(deadline).getTime() - Date.now();
  if (ms <= 0) return <span className="text-red-600">Délai dépassé — contactez le support</span>;
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const urgent = ms < 5 * 60 * 1000;
  return (
    <span className={urgent ? "font-bold text-red-600" : "font-bold text-orange-600"}>
      {m} min {String(s).padStart(2, "0")} s restantes
    </span>
  );
}

export default function OrderDetailPage() {
  const { reference } = useParams<{ reference: string }>();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: "success" | "error" } | null>(null);

  // État formulaire de dépôt (BUY) / déclaration de dépôt crypto (SELL)
  const [showProofForm, setShowProofForm] = useState(false);
  const [showDepositForm, setShowDepositForm] = useState(false);
  // Paiement PawaPay (BUY)
  const [payMethod, setPayMethod] = useState<"pawapay" | "manual">("manual");
  const [ppPhone, setPpPhone] = useState("");
  const [ppProvider, setPpProvider] = useState("");
  const [ppDeposit, setPpDeposit] = useState<PawapayDeposit | null>(null);
  const [ppBusy, setPpBusy] = useState(false);
  const [ppError, setPpError] = useState<string | null>(null);
  const [depositTxid, setDepositTxid] = useState("");
  const [depositConfirmed, setDepositConfirmed] = useState(false);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [form, setForm] = useState({
    senderNumber: "",
    senderName: "",
    transactionReference: "",
    paidAt: "",
    declaredAmount: "",
    confirm: false,
  });
  const [formError, setFormError] = useState<string | null>(null);

  // Confirmation DRAFT
  const [confirmAddr, setConfirmAddr] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Litige
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [dispute, setDispute] = useState({ reason: "", description: "" });

  const load = useCallback(async () => {
    try {
      const d = await api.get<Detail>(`/api/orders/${reference}`);
      setDetail(d);
      if (d.order.status === "PAYMENT_PENDING") {
        setForm((f) => ({ ...f, declaredAmount: d.order.totalFiatAmount }));
      }
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "Commande introuvable");
    }
  }, [reference]);

  useEffect(() => {
    load();
  }, [load]);

  // Restaure l'état du dépôt PawaPay (même après rechargement)
  useEffect(() => {
    if (!detail || !detail.pawapayEnabled || detail.order.side !== "BUY") return;
    const s = detail.order.status;
    if (!["PAYMENT_PENDING", "PAYMENT_SUBMITTED", "PAYMENT_UNDER_REVIEW"].includes(s)) return;
    let cancelled = false;
    api
      .get<{ deposit: PawapayDeposit | null }>(`/api/orders/${reference}/pawapay`)
      .then((d) => {
        if (!cancelled && d.deposit) {
          setPpDeposit(d.deposit);
          setPayMethod("pawapay");
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [detail, reference]);

  // Polling du statut tant que le dépôt est en cours (re-check serveur)
  useEffect(() => {
    if (!ppDeposit || !PP_PENDING_STATUSES.includes(ppDeposit.status)) return;
    const t = setInterval(() => {
      api
        .get<{ deposit: PawapayDeposit | null }>(`/api/orders/${reference}/pawapay?refresh=1`)
        .then((d) => {
          if (d.deposit) setPpDeposit(d.deposit);
        })
        .catch(() => undefined);
    }, 8000);
    return () => clearInterval(t);
  }, [ppDeposit?.status, reference]); // eslint-disable-line react-hooks/exhaustive-deps

  async function startPawapay() {
    setPpError(null);
    if (ppPhone.replace(/\D/g, "").length < 6) {
      setPpError("Numéro Mobile Money invalide");
      return;
    }
    setPpBusy(true);
    try {
      await api.post(`/api/orders/${reference}/pawapay`, {
        phoneNumber: ppPhone,
        ...(ppProvider ? { provider: ppProvider } : {}),
      });
      const d = await api.get<{ deposit: PawapayDeposit | null }>(
        `/api/orders/${reference}/pawapay`,
      );
      if (d.deposit) setPpDeposit(d.deposit);
    } catch (e) {
      setPpError(e instanceof RequestError ? e.message : "Initialisation impossible");
    } finally {
      setPpBusy(false);
    }
  }

  const order = detail?.order;
  const stepIdx = order ? clientStepIndex(order.status) : -1;
  const lastHistoryComment = useMemo(() => {
    if (!detail) return null;
    const withComment = [...detail.history].reverse().find((h) => h.comment);
    return withComment?.comment ?? null;
  }, [detail]);

  async function confirmOrder() {
    setFormError(null);
    if (!confirmAddr) {
      setFormError("Confirmez l'adresse du portefeuille");
      return;
    }
    setConfirming(true);
    try {
      await api.post(`/api/orders/${reference}/confirm`, { walletAddressConfirmed: true });
      await load();
      setToast({ msg: "Commande confirmée — instructions disponibles", kind: "success" });
    } catch (e) {
      setFormError(e instanceof RequestError ? e.message : "Confirmation impossible");
    } finally {
      setConfirming(false);
    }
  }

  function onFileChange(f: File | null) {
    setProofFile(f);
    if (proofPreview) URL.revokeObjectURL(proofPreview);
    setProofPreview(f ? URL.createObjectURL(f) : null);
  }

  async function submitProof(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!proofFile) return setFormError("Capture d'écran du paiement requise");
    if (!form.confirm) return setFormError("Confirmez la déclaration de paiement");

    const fd = new FormData();
    fd.append("senderNumber", form.senderNumber);
    fd.append("senderName", form.senderName);
    fd.append("transactionReference", form.transactionReference);
    fd.append("paidAt", form.paidAt || new Date().toISOString());
    fd.append("declaredAmount", form.declaredAmount);
    fd.append("confirmationDeclared", "true");
    fd.append("proof", proofFile);

    setSending(true);
    try {
      await api.form(`/api/orders/${reference}/submission`, fd);
      setShowProofForm(false);
      await load();
      setToast({ msg: "Justificatif transmis — en attente de vérification", kind: "success" });
    } catch (err) {
      setFormError(err instanceof RequestError ? err.message : "Envoi impossible");
    } finally {
      setSending(false);
    }
  }

  async function submitDepositDeclaration(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!depositConfirmed) {
      setFormError("Confirmez l'envoi de la crypto à l'adresse de dépôt");
      return;
    }
    setSending(true);
    try {
      await api.post(`/api/orders/${reference}/submission`, {
        txid: depositTxid.trim() || undefined,
      });
      setShowDepositForm(false);
      await load();
      setToast({ msg: "Dépôt déclaré — vérification sur la blockchain en cours", kind: "success" });
    } catch (err) {
      setFormError(err instanceof RequestError ? err.message : "Déclaration impossible");
    } finally {
      setSending(false);
    }
  }

  async function submitDispute(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    try {
      await api.post(`/api/orders/${reference}/dispute`, dispute);
      setDisputeOpen(false);
      await load();
      setToast({ msg: "Litige ouvert — notre équipe vous répondra", kind: "success" });
    } catch (err) {
      setFormError(err instanceof RequestError ? err.message : "Ouverture impossible");
    }
  }

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!detail || !order) return <LoadingBlock label="Chargement de la commande…" />;

  const symbol = detail.crypto?.symbol ?? "";
  const transfer = detail.transfers[0];
  const isSell = order.side === "SELL";
  const payout = detail.payouts?.[0] ?? null;
  const canSubmitProof =
    order.status === "PAYMENT_PENDING" || order.status === "PAYMENT_SUBMITTED";

  return (
    <div className="space-y-5">
      <Toast message={toast?.msg ?? null} kind={toast?.kind} onClose={() => setToast(null)} />

      {/* Document d'impression (export PDF) — visible uniquement à l'impression */}
      <div className="hidden border-b-2 border-slate-400 pb-4 print:block">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-lg font-black">MG-Exchange — Facture / récapitulatif</p>
            <p className="mt-1 text-sm">
              Référence {order.reference} · {isSell ? "Vente" : "Achat"} · créée le{" "}
              {fmtDate(order.createdAt)}
            </p>
          </div>
          <div className="text-right text-sm">
            <p>
              <strong>Statut :</strong> {STATUS_LABELS[order.status as OrderStatus] ?? order.status}
            </p>
            <p className="mt-1">Édité le {fmtDate(new Date().toISOString())}</p>
          </div>
        </div>
      </div>

      {/* En-tête */}
      <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-black text-slate-50 md:text-2xl">{order.reference}</h1>
            <StatusBadge status={order.status} />
          </div>
          <p className="mt-1 text-sm text-slate-400">
            <span className="mr-1.5 rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-400">
              {isSell ? "Vente" : "Achat"}
            </span>
            {isSell
              ? `${order.cryptoAmount} ${symbol} vendus`
              : fmtCrypto(order.cryptoReceived, symbol)}{" "}
            · créée le {fmtDate(order.createdAt)}
          </p>
        </div>
        <button
          onClick={() => window.print()}
          className="btn-secondary text-xs print:hidden"
        >
          <Printer size={14} /> Facture / récapitulatif
        </button>
      </div>

      {/* Pipeline */}
      <div className="card overflow-x-auto p-4 print:hidden">
        <ol className="flex min-w-max items-center gap-1 md:gap-2">
          {CLIENT_STEPS.map((s, i) => {
            const done = stepIdx > i || order.status === "COMPLETED";
            const current = stepIdx === i;
            const bad = isRejectedFamily(order.status) || isDisputed(order.status);
            return (
              <li key={s.label} className="flex items-center">
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    done
                      ? "bg-emerald-500/150 text-white"
                      : current
                        ? bad
                          ? "bg-red-500/150 text-white"
                          : "bg-accent-500 text-white"
                        : "bg-slate-700 text-slate-400"
                  }`}
                >
                  {done ? "✓" : i + 1}
                </div>
                <span
                  className={`ml-1.5 hidden text-[11px] font-medium md:inline ${
                    current ? "text-slate-50" : done ? "text-emerald-300" : "text-slate-500"
                  }`}
                >
                  {s.label}
                </span>
                {i < CLIENT_STEPS.length - 1 && (
                  <span className={`mx-1.5 h-px w-4 md:w-6 ${done ? "bg-emerald-400" : "bg-slate-700"}`} />
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {formError && <Alert kind="error">{formError}</Alert>}

      {/* ===== DRAFT : récapitulatif + confirmation ===== */}
      {order.status === "DRAFT" && (
        <div className="card p-5">
          <h2 className="font-bold text-slate-50">
            {isSell ? "Confirmez votre vente" : "Confirmez votre commande"}
          </h2>
          <dl className="mt-4 space-y-2 text-sm">
            {isSell ? (
              <>
                <div className="flex justify-between"><dt className="text-slate-400">Vous vendez</dt><dd className="font-bold">{order.cryptoAmount} {symbol}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Réseau</dt><dd>{detail.network?.name} ({detail.network?.code})</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Adresse de dépôt</dt><dd className="max-w-[60%] truncate font-mono text-xs">{order.walletAddress}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Crédit estimé (net)</dt><dd className="font-bold text-emerald-300">{fmtFiat(order.totalFiatAmount, order.fiatCurrency)}</dd></div>
              </>
            ) : (
              <>
                <div className="flex justify-between"><dt className="text-slate-400">Vous recevez</dt><dd className="font-bold">{fmtCrypto(order.cryptoReceived, symbol)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Réseau</dt><dd>{detail.network?.name} ({detail.network?.code})</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Adresse destinataire</dt><dd className="max-w-[60%] truncate font-mono text-xs">{order.walletAddress}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Frais</dt><dd>{fmtFiat(order.feeAmount, order.fiatCurrency)}</dd></div>
                <div className="flex justify-between border-t border-slate-800 pt-2 text-base">
                  <dt className="font-bold">Total à payer</dt>
                  <dd className="font-black text-accent-600">{fmtFiat(order.totalFiatAmount, order.fiatCurrency)}</dd>
                </div>
              </>
            )}
          </dl>
          <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm text-slate-400">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4"
              checked={confirmAddr}
              onChange={(e) => setConfirmAddr(e.target.checked)}
            />
            {isSell
              ? "Je confirme avoir copié l'adresse de dépôt de la plateforme et n'envoyer la crypto que sur ce réseau."
              : `Je confirme l'adresse du portefeuille destinataire (${order.walletAddress}).`}
          </label>
          <button onClick={confirmOrder} disabled={confirming} className="btn-primary mt-4 w-full">
            {confirming && <Spinner className="h-4 w-4 text-white" />}
            {isSell
              ? "Confirmer et recevoir les instructions de dépôt"
              : "Confirmer et recevoir les instructions de paiement"}
          </button>
        </div>
      )}

      {/* ===== SELL · PAYMENT_PENDING : instructions de dépôt crypto ===== */}
      {isSell && order.status === "PAYMENT_PENDING" && (
        <div className="card border-t-4 border-t-orange-500 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-50">Instructions de dépôt</h2>
            <span className="flex items-center gap-1.5 text-xs font-semibold text-orange-400">
              <Clock size={14} />
              {order.rateExpiresAt && <Countdown deadline={order.rateExpiresAt} />}
            </span>
          </div>

          <div data-theme="dark" className="mt-4 rounded-xl bg-navy-900 p-4 text-white">
            <p className="text-xs tracking-wide text-slate-500">
              Montant exact à envoyer sur {detail.network?.name}
            </p>
            <p className="mt-1 text-3xl font-black text-orange-400">
              {order.cryptoAmount} {symbol}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Envoyez EXACTEMENT cette quantité sur le réseau {detail.network?.code} — un envoi sur
              un autre réseau est irrécupérable.
            </p>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-slate-400">Adresse de dépôt (plateforme)</dt>
              <dd className="flex items-center gap-2">
                <span className="break-all font-mono text-xs font-bold text-slate-100">
                  {order.walletAddress}
                </span>
                <CopyButton value={order.walletAddress} />
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-400">Réseau</dt>
              <dd className="font-bold text-slate-50">{detail.network?.name} ({detail.network?.code})</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-400">Vous recevrez (net)</dt>
              <dd className="font-bold text-emerald-300">
                {fmtFiat(order.totalFiatAmount, order.fiatCurrency)} sur {order.payoutMomoOperator}{" "}
                <span className="font-mono">{order.payoutMomoNumber}</span>
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-slate-400">Référence de commande</dt>
              <dd className="flex items-center gap-2">
                <span className="font-mono font-bold">{order.reference}</span>
                <CopyButton value={order.reference} />
              </dd>
            </div>
          </dl>

          <p className="mt-4 rounded-xl bg-slate-800/60 p-3 text-xs leading-relaxed text-slate-400">
            <strong>Procédure :</strong> envoyez la crypto depuis votre portefeuille vers l&apos;adresse
            ci-dessus, puis déclarez le dépôt (TXID recommandé). Un agent vérifie la transaction sur
            la blockchain avant tout crédit Mobile Money.
          </p>

          <button
            onClick={() => setShowDepositForm((v) => !v)}
            className="btn-accent mt-5 w-full"
          >
            <Upload size={16} />
            J&apos;ai envoyé la crypto — déclarer le dépôt
          </button>
        </div>
      )}

      {/* ===== ACHAT · PAYMENT_PENDING : choix du mode de paiement ===== */}
      {!isSell && order.status === "PAYMENT_PENDING" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-2xl border border-slate-800 bg-slate-900 p-1.5">
            <button
              type="button"
              onClick={() => setPayMethod("pawapay")}
              disabled={!detail.pawapayEnabled}
              className={`rounded-xl py-2.5 text-sm font-bold transition disabled:opacity-40 ${
                payMethod === "pawapay"
                  ? "bg-emerald-500 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              PawaPay (push)
            </button>
            <button
              type="button"
              onClick={() => setPayMethod("manual")}
              className={`rounded-xl py-2.5 text-sm font-bold transition ${
                payMethod === "manual"
                  ? "bg-accent-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Dépôt manuel
            </button>
          </div>

          {/* --- PawaPay --- */}
          {payMethod === "pawapay" && detail.pawapayEnabled && (
            <div className="card border-t-4 border-t-emerald-500 p-5">
              <h2 className="font-bold text-slate-50">Payer avec PawaPay</h2>
              {ppError && <Alert kind="error">{ppError}</Alert>}

              {!ppDeposit ? (
                <>
                  <p className="mt-1 text-sm text-slate-400">
                    Un push arrive sur votre téléphone : validez avec votre code Mobile Money,
                    le montant de {fmtFiat(order.totalFiatAmount, order.fiatCurrency)} est
                    débité automatiquement.
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label" htmlFor="ppPhone">
                        Numéro Mobile Money
                      </label>
                      <input
                        id="ppPhone"
                        type="tel"
                        inputMode="tel"
                        className="input"
                        placeholder="+250 7…"
                        value={ppPhone}
                        onChange={(e) => setPpPhone(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label" htmlFor="ppProvider">Opérateur</label>
                      <select
                        id="ppProvider"
                        className="input"
                        value={ppProvider}
                        onChange={(e) => setPpProvider(e.target.value)}
                      >
                        <option value="">Auto (détection PawaPay)</option>
                        <option value="MTN_MOMO_RWA">MTN MoMo</option>
                        <option value="AIRTEL_RWA">Airtel Money</option>
                      </select>
                    </div>
                  </div>
                  <button
                    onClick={startPawapay}
                    disabled={ppBusy}
                    className="btn-primary mt-4 w-full"
                  >
                    {ppBusy && <Spinner className="h-4 w-4 text-white" />}
                    Payer {fmtFiat(order.totalFiatAmount, order.fiatCurrency)}
                  </button>
                  <p className="mt-3 text-center text-xs text-slate-500">
                    Paiement sécurisé par l&apos;opérateur — aucun nom d&apos;utilisateur ni mot de
                    passe MGX partagé.
                  </p>
                </>
              ) : (
                <>
                  <div
                    className={`mt-3 rounded-xl p-4 ${
                      ppDeposit.status === "COMPLETED"
                        ? "bg-emerald-500/10 text-emerald-200"
                        : ppDeposit.status === "FAILED" || ppDeposit.status === "REJECTED"
                          ? "bg-red-500/10 text-red-200"
                          : "bg-orange-500/10 text-orange-200"
                    }`}
                  >
                    <p className="text-sm font-bold">
                      {PP_STATUS_LABELS[ppDeposit.status] ?? ppDeposit.status}
                    </p>
                    <p className="mt-1 text-xs opacity-80">
                      Dépôt {ppDeposit.depositId.slice(0, 8)}… · {fmtFiat(ppDeposit.amount, ppDeposit.currency)}
                      {ppDeposit.providerTransactionId
                        ? ` · réf ${ppDeposit.providerTransactionId}`
                        : ""}
                    </p>
                    {ppDeposit.failureReason && (
                      <p className="mt-1 text-xs">
                        Motif :{" "}
                        {String(
                          (ppDeposit.failureReason as { failureMessage?: string })
                            .failureMessage ?? JSON.stringify(ppDeposit.failureReason),
                        )}
                      </p>
                    )}
                  </div>
                  {(ppDeposit.status === "FAILED" ||
                    ppDeposit.status === "REJECTED" ||
                    ppDeposit.status === "NOT_FOUND") && (
                    <button
                      onClick={() => setPpDeposit(null)}
                      className="btn-secondary mt-4 w-full"
                    >
                      Réessayer le paiement
                    </button>
                  )}
                  {PP_PENDING_STATUSES.includes(ppDeposit.status) && (
                    <p className="mt-3 flex items-center justify-center gap-2 text-xs text-slate-500">
                      <Spinner className="h-3.5 w-3.5" /> Actualisation automatique…
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {/* --- Dépôt manuel --- */}
          {payMethod === "manual" && detail.paymentAccount && (
        <div className="card border-t-4 border-t-accent-500 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-50">Instructions de paiement</h2>
            <span className="flex items-center gap-1.5 text-xs font-semibold text-orange-600">
              <Clock size={14} />
              {order.paymentDeadline ? <Countdown deadline={order.paymentDeadline} /> : ""}
            </span>
          </div>

          <div data-theme="dark" className="mt-4 rounded-xl bg-navy-900 p-4 text-white">
            <p className="text-xs tracking-wide text-slate-500">Montant exact à envoyer</p>
            <p className="mt-1 text-3xl font-black text-accent-400">
              {fmtFiat(order.totalFiatAmount, order.fiatCurrency)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Envoyez EXACTEMENT ce montant — un écart retarde la vérification.
            </p>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Opérateur</dt>
              <dd className="font-bold text-slate-50">
                {detail.paymentAccount.methodName} · {detail.paymentAccount.label}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Bénéficiaire</dt>
              <dd className="font-bold text-slate-50">{detail.paymentAccount.accountHolderName}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-slate-400">Numéro Mobile Money</dt>
              <dd className="flex items-center gap-2">
                <span className="font-mono text-base font-bold text-slate-50">
                  {detail.paymentAccount.accountNumber}
                </span>
                <CopyButton value={detail.paymentAccount.accountNumber.replace(/\s/g, "")} label="Copier le numéro" />
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="text-slate-400">Montant</dt>
              <dd className="flex items-center gap-2">
                <span className="font-bold">{fmtFiat(order.totalFiatAmount, order.fiatCurrency)}</span>
                <CopyButton value={String(order.totalFiatAmount)} label="Copier le montant" />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-slate-400">Référence de commande</dt>
              <dd className="flex items-center gap-2">
                <span className="font-mono font-bold">{order.reference}</span>
                <CopyButton value={order.reference} />
              </dd>
            </div>
          </dl>

          {detail.paymentAccount.instructions && (
            <p className="mt-4 rounded-xl bg-slate-800/60 p-3 text-xs leading-relaxed text-slate-400">
              <strong>Procédure :</strong> {detail.paymentAccount.instructions}
            </p>
          )}

          <button onClick={() => setShowProofForm((v) => !v)} className="btn-accent mt-5 w-full">
            <Upload size={16} />
            J&apos;ai effectué le paiement — déclarer le transfert
          </button>
        </div>
          )}
        </div>
      )}

      {/* ===== ACHAT · dépôt PawaPay en vérification ===== */}
      {!isSell &&
        ppDeposit &&
        (order.status === "PAYMENT_SUBMITTED" ||
          order.status === "PAYMENT_UNDER_REVIEW") && (
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-50">Paiement PawaPay</h2>
              <StatusBadge status={order.status} />
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-400">Montant</dt>
                <dd className="font-bold">
                  {fmtFiat(ppDeposit.amount, ppDeposit.currency)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Numéro débité</dt>
                <dd className="font-mono text-xs font-bold">{ppDeposit.phoneNumber}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-400">Référence opérateur</dt>
                <dd className="break-all font-mono text-xs font-bold">
                  {ppDeposit.providerTransactionId ?? ppDeposit.depositId}
                </dd>
              </div>
            </dl>
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-cyan-500/15 p-3 text-sm text-cyan-200">
              <ShieldAlert size={16} />
              Paiement confirmé par le provider — contrôle par un agent en cours.
              {lastHistoryComment ? ` (${lastHistoryComment})` : ""}
            </p>
          </div>
        )}

      {/* ===== SELL · formulaire de déclaration de dépôt ===== */}
      {isSell && showDepositForm && canSubmitProof && (
        <form onSubmit={submitDepositDeclaration} className="card space-y-4 border-t-4 border-t-orange-500 p-5">
          <h2 className="font-bold text-slate-50">Déclaration du dépôt crypto</h2>
          {formError && <Alert kind="error">{formError}</Alert>}

          <div>
            <label className="label" htmlFor="depositTxid">
              Transaction hash (TXID) — recommandé
            </label>
            <input
              id="depositTxid"
              className="input font-mono text-xs"
              placeholder="Hash de votre envoi (8 à 128 caractères)"
              value={depositTxid}
              onChange={(e) => setDepositTxid(e.target.value.trim())}
              spellCheck={false}
            />
            <p className="mt-1 text-xs text-slate-400">
              Visible dans votre portefeuille ou sur l&apos;explorateur {detail.network?.code}.
            </p>
          </div>

          <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-slate-800/60 p-3 text-sm text-slate-300">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4"
              checked={depositConfirmed}
              onChange={(e) => setDepositConfirmed(e.target.checked)}
            />
            Je confirme avoir envoyé {order.cryptoAmount} {symbol} à l&apos;adresse de dépôt de la
            plateforme sur le réseau {detail.network?.code}.
          </label>

          <div className="flex gap-3">
            <button type="button" onClick={() => setShowDepositForm(false)} className="btn-secondary flex-1">
              Annuler
            </button>
            <button type="submit" disabled={sending} className="btn-primary flex-1">
              {sending && <Spinner className="h-4 w-4 text-white" />}
              Déclarer le dépôt
            </button>
          </div>
        </form>
      )}

      {/* ===== ACHAT · formulaire de preuve ===== */}
      {!isSell && showProofForm && canSubmitProof && (
        <form onSubmit={submitProof} className="card space-y-4 border-t-4 border-t-emerald-500 p-5">
          <h2 className="font-bold text-slate-50">Déclaration du paiement</h2>
          {formError && <Alert kind="error">{formError}</Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="senderNumber">Numéro Mobile Money utilisé</label>
              <input
                id="senderNumber"
                required
                className="input"
                placeholder="+250 7xx xxx xxx"
                value={form.senderNumber}
                onChange={(e) => setForm({ ...form, senderNumber: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="senderName">Nom du titulaire (si disponible)</label>
              <input
                id="senderName"
                className="input"
                placeholder="Nom du compte expéditeur"
                value={form.senderName}
                onChange={(e) => setForm({ ...form, senderName: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="txRef">Référence de transaction Mobile Money</label>
              <input
                id="txRef"
                required
                minLength={3}
                className="input font-mono"
                placeholder="Ex. MP241215.1432.A12345"
                value={form.transactionReference}
                onChange={(e) => setForm({ ...form, transactionReference: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="paidAt">Date et heure du paiement</label>
              <input
                id="paidAt"
                type="datetime-local"
                required
                className="input"
                value={form.paidAt}
                onChange={(e) => setForm({ ...form, paidAt: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="declaredAmount">Montant envoyé ({order.fiatCurrency})</label>
              <input
                id="declaredAmount"
                required
                inputMode="decimal"
                className="input"
                value={form.declaredAmount}
                onChange={(e) => setForm({ ...form, declaredAmount: e.target.value.replace(/[^\d.]/g, "") })}
              />
            </div>
          </div>

          {/* Upload + aperçu */}
          <div>
            <label className="label" htmlFor="proof">Capture d&apos;écran du justificatif</label>
            <input
              id="proof"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="input"
              onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
            />
            <p className="mt-1 text-xs text-slate-400">Formats : JPG, JPEG, PNG, WEBP · 5 Mo maximum</p>
            {proofPreview && (
              <div className="mt-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={proofPreview}
                  alt="Aperçu du justificatif"
                  className="max-h-64 rounded-xl border border-slate-700 object-contain"
                />
              </div>
            )}
          </div>

          <label className="flex cursor-pointer items-start gap-2 rounded-xl bg-slate-800/60 p-3 text-sm text-slate-300">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4"
              checked={form.confirm}
              onChange={(e) => setForm({ ...form, confirm: e.target.checked })}
            />
            Je confirme avoir effectué ce paiement et certifie que les informations fournies sont
            exactes.
          </label>

          <div className="flex gap-3">
            <button type="button" onClick={() => setShowProofForm(false)} className="btn-secondary flex-1">
              Annuler
            </button>
            <button type="submit" disabled={sending} className="btn-primary flex-1">
              {sending && <Spinner className="h-4 w-4 text-white" />}
              Soumettre le justificatif
            </button>
          </div>
        </form>
      )}

      {/* ===== SELL · dépôt déclaré (attente vérification) ===== */}
      {isSell &&
        (order.status === "PAYMENT_SUBMITTED" || order.status === "PAYMENT_UNDER_REVIEW") && (
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-50">Dépôt déclaré</h2>
              <StatusBadge status={order.status} />
            </div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-slate-400">Quantité à recevoir</dt>
                <dd className="font-bold">{order.cryptoAmount} {symbol}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Adresse de dépôt</dt>
                <dd className="truncate font-mono text-xs">{order.walletAddress}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-400">Transaction (TXID)</dt>
                <dd className="break-all font-mono text-xs">
                  {order.depositTxid ? (
                    <a
                      href={`https://${detail.network?.explorerBaseUrl ?? ""}${order.depositTxid}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 font-bold text-accent-400 hover:underline"
                    >
                      {order.depositTxid.slice(0, 28)}… <ExternalLink size={12} />
                    </a>
                  ) : (
                    <span className="text-slate-500">Non fourni — à confirmer par l&apos;agent</span>
                  )}
                </dd>
              </div>
            </dl>
            {order.status === "PAYMENT_UNDER_REVIEW" && (
              <p className="mt-4 flex items-center gap-2 rounded-xl bg-cyan-500/15 p-3 text-sm text-cyan-200">
                <ShieldAlert size={16} />
                Vérification sur la blockchain en cours — un agent contrôle la réception réelle du
                dépôt.
                {lastHistoryComment ? ` (${lastHistoryComment})` : ""}
              </p>
            )}
            {!showDepositForm && canSubmitProof && order.status === "PAYMENT_SUBMITTED" && (
              <button onClick={() => setShowDepositForm(true)} className="btn-secondary mt-4">
                Corriger / compléter la déclaration (TXID)
              </button>
            )}
          </div>
        )}

      {/* ===== ACHAT · justificatif déposé ===== */}
      {!isSell && detail.submission && (order.status === "PAYMENT_SUBMITTED" || order.status === "PAYMENT_UNDER_REVIEW") && (
        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-slate-50">Justificatif transmis</h2>
            <StatusBadge status={order.status} />
          </div>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-slate-400">Référence déclarée</dt><dd className="font-mono font-bold">{detail.submission.transactionReference}</dd></div>
            <div><dt className="text-slate-400">Montant déclaré</dt><dd className="font-bold">{fmtFiat(detail.submission.declaredAmount, detail.submission.currency)}</dd></div>
            <div><dt className="text-slate-400">Numéro expéditeur</dt><dd className="font-mono">{detail.submission.senderNumber}</dd></div>
            <div><dt className="text-slate-400">Déposé le</dt><dd>{fmtDate(detail.submission.submittedAt)}</dd></div>
          </dl>
          {detail.proofUrl && (
            <div className="mt-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={detail.proofUrl}
                alt="Justificatif de paiement"
                className="max-h-72 rounded-xl border border-slate-700 object-contain"
              />
            </div>
          )}
          {order.status === "PAYMENT_UNDER_REVIEW" && (
            <p className="mt-4 flex items-center gap-2 rounded-xl bg-cyan-500/15 p-3 text-sm text-cyan-200">
              <ShieldAlert size={16} />
              Vérification en cours — un administrateur contrôle la réception réelle des fonds.
              {lastHistoryComment ? ` (${lastHistoryComment})` : ""}
            </p>
          )}
          {!showProofForm && canSubmitProof && order.status === "PAYMENT_SUBMITTED" && (
            <button onClick={() => setShowProofForm(true)} className="btn-secondary mt-4">
              Remplacer le justificatif (complément demandé)
            </button>
          )}
        </div>
      )}

      {/* ===== Confirmation ===== */}
      {order.status === "PAYMENT_RECEIVED" && (
        <div className="card border-t-4 border-t-emerald-500 p-5 text-center">
          <CheckCircle2 size={40} className="mx-auto text-emerald-500" />
          <h2 className="mt-3 text-lg font-bold text-slate-50">
            {isSell ? "Dépôt confirmé ✓" : "Paiement confirmé ✓"}
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {isSell ? (
              <>
                Votre dépôt de {order.cryptoAmount} {symbol} est confirmé. Le crédit de{" "}
                {fmtFiat(order.totalFiatAmount, order.fiatCurrency)} sur {order.payoutMomoOperator}{" "}
                <span className="font-mono">{order.payoutMomoNumber}</span> va être exécuté par notre
                équipe.
              </>
            ) : (
              <>
                Nous avons bien reçu {fmtFiat(order.totalFiatAmount, order.fiatCurrency)}. Le
                transfert de {fmtCrypto(order.cryptoReceived, symbol)} va être exécuté par notre
                équipe.
              </>
            )}
          </p>
        </div>
      )}

      {/* ===== SELL · crédit Mobile Money ===== */}
      {isSell &&
        (order.status === "CRYPTO_PROCESSING" ||
          order.status === "CRYPTO_BROADCAST" ||
          order.status === "BLOCKCHAIN_CONFIRMING") && (
          <div className="card border-t-4 border-t-indigo-500 p-5">
            <h2 className="font-bold text-slate-50">
              {order.status === "CRYPTO_PROCESSING"
                ? "Préparation du crédit Mobile Money…"
                : order.status === "CRYPTO_BROADCAST"
                  ? "Mobile Money envoyé"
                  : "Confirmation du crédit en cours"}
            </h2>
            {payout ? (
              <dl className="mt-4 space-y-2.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-400">Montant crédité</dt>
                  <dd className="font-bold text-emerald-300">
                    {fmtFiat(payout.amountFiat, payout.currency)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-400">Numéro</dt>
                  <dd className="font-mono font-bold text-slate-100">
                    {payout.momoOperator} · {payout.momoNumber}
                  </dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <dt className="text-slate-400">Référence opérateur</dt>
                  <dd className="flex items-center gap-2">
                    <span className="font-mono font-bold">{payout.momoReference}</span>
                    <CopyButton value={payout.momoReference} />
                  </dd>
                </div>
                {payout.sentAt && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-slate-400">Envoyé le</dt>
                    <dd>{fmtDate(payout.sentAt)}</dd>
                  </div>
                )}
              </dl>
            ) : (
              <p className="mt-3 flex items-center gap-2 text-sm text-slate-400">
                <Spinner className="h-4 w-4" /> Un agent prépare le crédit vers votre numéro Mobile
                Money.
              </p>
            )}
            <p className="mt-4 rounded-xl bg-slate-800/60 p-3 text-xs text-slate-400">
              Vérifiez la réception sur votre compte Mobile Money. En cas d&apos;écart, ouvrez un
              litige depuis l&apos;historique.
            </p>
          </div>
        )}

      {/* ===== ACHAT · transfert crypto ===== */}
      {!isSell &&
        (order.status === "CRYPTO_PROCESSING" || order.status === "CRYPTO_BROADCAST" || order.status === "BLOCKCHAIN_CONFIRMING") && (
        <div className="card border-t-4 border-t-indigo-500 p-5">
          <h2 className="font-bold text-slate-50">
            {order.status === "CRYPTO_PROCESSING" ? "Transfert en préparation…" : "Cryptomonnaies envoyées"}
          </h2>
          {transfer ? (
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-slate-400">Quantité</dt><dd className="font-bold">{fmtCrypto(transfer.quantity, symbol)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-slate-400">Destinataire</dt><dd className="max-w-[60%] truncate font-mono text-xs">{transfer.toAddress}</dd></div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-slate-400">Transaction (TXID)</dt>
                <dd className="flex items-center gap-2">
                  <a
                    href={transfer.explorerUrl ?? `https://${detail.network?.explorerBaseUrl ?? ""}${transfer.txid}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 font-mono text-xs font-bold text-accent-600 hover:underline"
                  >
                    {transfer.txid.slice(0, 14)}… <ExternalLink size={12} />
                  </a>
                  <CopyButton value={transfer.txid} />
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-400">Confirmations réseau</dt>
                <dd className="font-bold">
                  {transfer.confirmations} / {transfer.requiredConfirmations}
                </dd>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-accent-500 transition-all"
                  style={{
                    width: `${Math.min(100, (transfer.confirmations / transfer.requiredConfirmations) * 100)}%`,
                  }}
                />
              </div>
            </dl>
          ) : (
            <p className="mt-3 flex items-center gap-2 text-sm text-slate-400">
              <Spinner className="h-4 w-4" /> L&apos;opérateur prépare l&apos;envoi sur le réseau {detail.network?.name}.
            </p>
          )}
        </div>
      )}

      {/* ===== Terminée : reçu final ===== */}
      {order.status === "COMPLETED" && (
        <div className="card border-t-4 border-t-green-500 p-5" id="receipt">
          <div className="text-center">
            <CheckCircle2 size={40} className="mx-auto text-green-500" />
            <h2 className="mt-3 text-lg font-bold text-slate-50">Transaction terminée ✓</h2>
          </div>
          <dl className="mx-auto mt-4 max-w-md space-y-2 text-sm">
            {isSell ? (
              <>
                <div className="flex justify-between"><dt className="text-slate-400">Montant reçu</dt><dd className="font-bold text-green-300">{payout ? fmtFiat(payout.amountFiat, payout.currency) : fmtFiat(order.totalFiatAmount, order.fiatCurrency)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Numéro crédité</dt><dd className="font-mono text-xs font-bold">{payout ? `${payout.momoOperator} · ${payout.momoNumber}` : `${order.payoutMomoOperator} · ${order.payoutMomoNumber}`}</dd></div>
                {payout && (
                  <div className="flex justify-between gap-3"><dt className="text-slate-400">Référence opérateur</dt><dd className="font-mono font-bold">{payout.momoReference}</dd></div>
                )}
                {order.depositTxid && (
                  <div className="flex flex-wrap justify-between gap-2">
                    <dt className="text-slate-400">Dépôt (TXID)</dt>
                    <dd>
                      <a href={`https://${detail.network?.explorerBaseUrl ?? ""}${order.depositTxid}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 font-mono text-xs font-bold text-accent-400 hover:underline">
                        {order.depositTxid.slice(0, 18)}… <ExternalLink size={12} />
                      </a>
                    </dd>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="flex justify-between"><dt className="text-slate-400">Quantité livrée</dt><dd className="font-bold text-green-300">{fmtCrypto(order.cryptoReceived, symbol)}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-slate-400">Adresse</dt><dd className="max-w-[60%] truncate font-mono text-xs">{order.walletAddress}</dd></div>
              </>
            )}
            {transfer && (
              <>
                <div className="flex flex-wrap justify-between gap-2">
                  <dt className="text-slate-400">Hash transaction</dt>
                  <dd>
                    <a href={transfer.explorerUrl ?? "#"} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 font-mono text-xs font-bold text-accent-600 hover:underline">
                      {transfer.txid.slice(0, 18)}… <ExternalLink size={12} />
                    </a>
                  </dd>
                </div>
                <div className="flex justify-between"><dt className="text-slate-400">Confirmations</dt><dd className="font-bold">{transfer.confirmations} / {transfer.requiredConfirmations}</dd></div>
              </>
            )}
            <div className="flex justify-between">
              <dt className="text-slate-400">{isSell ? "Montant vendu" : "Montant payé"}</dt>
              <dd className="font-bold">
                {isSell ? `${order.cryptoAmount} ${symbol}` : fmtFiat(order.totalFiatAmount, order.fiatCurrency)}
              </dd>
            </div>
            <div className="flex justify-between"><dt className="text-slate-400">Terminée le</dt><dd>{fmtDate(order.completedAt)}</dd></div>
          </dl>
            <button onClick={() => window.print()} className="btn-secondary mx-auto mt-5 flex print:hidden">
            <FileText size={16} /> Télécharger la facture (PDF)
          </button>
        </div>
      )}

      {/* ===== Rejet / litige ===== */}
      {order.status === "REJECTED" && (
        <div className="card border-t-4 border-t-red-500 p-5">
          <h2 className="font-bold text-red-300">Paiement rejeté</h2>
          <p className="mt-2 rounded-xl bg-red-500/15 p-3 text-sm text-red-200">
            <strong>Motif :</strong> {lastHistoryComment ?? "Voir l'historique"}
          </p>
          <p className="mt-3 text-sm text-slate-400">
            Vous pouvez contester cette décision ou demander un remboursement si vos fonds ont bien
            été reçus.
          </p>
          {!disputeOpen && (
            <button onClick={() => setDisputeOpen(true)} className="btn-danger mt-4">
              Contester / ouvrir un litige
            </button>
          )}
        </div>
      )}

      {order.status === "DISPUTED" && (
        <div className="card border-t-4 border-t-rose-500 p-5">
          <h2 className="font-bold text-rose-300">Litige en cours</h2>
          <p className="mt-2 text-sm text-slate-400">
            {detail.disputes[0]
              ? `Motif : ${detail.disputes[0].reason} — notre équipe examine votre dossier.`
              : lastHistoryComment ?? "Notre équipe examine votre dossier."}
          </p>
        </div>
      )}

      {order.status === "REFUND_PENDING" && (
        <div className="card border-t-4 border-t-orange-500 p-5">
          <h2 className="font-bold text-orange-300">Remboursement en cours</h2>
          <p className="mt-2 text-sm text-slate-400">Votre remboursement est en cours de traitement.</p>
        </div>
      )}

      {order.status === "REFUNDED" && (
        <div className="card border-t-4 border-t-slate-400 p-5">
          <h2 className="font-bold text-slate-200">Remboursement effectué</h2>
          <p className="mt-2 text-sm text-slate-400">
            {detail.refunds[0]?.momoReference
              ? `Référence Mobile Money : ${detail.refunds[0].momoReference}`
              : "Votre commande a été remboursée."}
          </p>
        </div>
      )}

      {/* Formulaire litige */}
      {disputeOpen && (
        <form onSubmit={submitDispute} className="card space-y-3 border-t-4 border-t-rose-500 p-5">
          <h2 className="font-bold text-slate-50">Ouvrir un litige</h2>
          <div>
            <label className="label" htmlFor="dReason">Motif</label>
            <input
              id="dReason"
              required
              minLength={3}
              className="input"
              placeholder="Paiement non reçu, montant incohérent…"
              value={dispute.reason}
              onChange={(e) => setDispute({ ...dispute, reason: e.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="dDesc">Description détaillée</label>
            <textarea
              id="dDesc"
              required
              minLength={10}
              rows={4}
              className="input"
              placeholder="Décrivez les faits, dates, montants…"
              value={dispute.description}
              onChange={(e) => setDispute({ ...dispute, description: e.target.value })}
            />
          </div>
          <div className="flex gap-3">
            <button type="button" onClick={() => setDisputeOpen(false)} className="btn-secondary flex-1">Annuler</button>
            <button type="submit" className="btn-danger flex-1">Soumettre le litige</button>
          </div>
        </form>
      )}

      {/* Historique */}
      <section className="card p-5">
        <h2 className="font-bold text-slate-50">Historique de la commande</h2>
        <ol className="mt-4 space-y-4 border-l-2 border-slate-800 pl-4">
          {detail.history.map((h, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[23px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-accent-500" />
              <p className="text-sm font-semibold text-slate-50">
                {h.fromStatus ? `${STATUS_LABELS[h.fromStatus as OrderStatus] ?? h.fromStatus} → ` : ""}
                {STATUS_LABELS[h.toStatus as OrderStatus] ?? h.toStatus}
              </p>
              <p className="text-xs text-slate-400">
                {fmtDate(h.createdAt)} · {h.actorRole === "SYSTEM" ? "Système" : h.actorRole}
              </p>
              {h.comment && <p className="mt-1 rounded-lg bg-slate-800/60 p-2 text-xs text-slate-400">{h.comment}</p>}
            </li>
          ))}
        </ol>
      </section>

      {/* Pied de document d'impression (export PDF) */}
      <div className="mt-6 hidden border-t border-slate-400 pt-3 text-xs print:block">
        <p>
          MG-Exchange — Facture / récapitulatif de la commande {order.reference}, généré depuis
          l&apos;espace client.
        </p>
        <p className="mt-1">
          Démonstration : données fictives marquées DEMO. Ce document ne vaut pas reçu bancaire —
          la validation financière reste confirmée par un agent MGX.
        </p>
      </div>
    </div>
  );
}
