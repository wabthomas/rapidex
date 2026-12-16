import type { ReactNode } from "react";
import { fmtCrypto, fmtDate } from "@/lib/api-client";
import { addDec, formatDec, parseDec, subDec } from "@/lib/domain/money";
import { STATUS_LABELS, type OrderStatus } from "@/lib/domain/status";

export interface InvoiceCustomer {
  full_name: string | null;
  email: string;
  phone: string | null;
  country?: string | null;
  kyc_status?: string | null;
}

export interface OrderInvoiceDetail {
  order: {
    reference: string;
    status: OrderStatus;
    side: "BUY" | "SELL";
    cryptoAmount: string;
    cryptoReceived: string;
    walletAddress: string;
    fiatCurrency: string;
    rate: string;
    feeAmount: string;
    totalFiatAmount: string;
    paymentDeadline: string | null;
    receivedAt: string | null;
    completedAt: string | null;
    createdAt: string;
    payoutMomoNumber: string | null;
    payoutMomoOperator: string | null;
    depositTxid: string | null;
    depositAmount: string | null;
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

const ISSUER = {
  brand: "MG-Exchange",
  legalName: "MG-Exchange SARL",
  tagline: "Change crypto ↔ Mobile Money",
  address: "Kigali, Rwanda",
  email: "support@mg-exchange.example",
};

const PAID_STATUSES = new Set<OrderStatus>([
  "PAYMENT_RECEIVED",
  "CRYPTO_PROCESSING",
  "CRYPTO_BROADCAST",
  "BLOCKCHAIN_CONFIRMING",
  "COMPLETED",
]);

function statusTone(status: OrderStatus): string {
  if (status === "COMPLETED") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  if (status === "REJECTED" || status === "REFUNDED" || status === "REFUND_PENDING") {
    return "border-red-200 bg-red-50 text-red-700";
  }
  if (status === "DISPUTED") return "border-orange-200 bg-orange-50 text-orange-700";
  if (status === "DRAFT" || status === "PAYMENT_PENDING") {
    return "border-amber-200 bg-amber-50 text-amber-700";
  }
  return "border-cyan-200 bg-cyan-50 text-cyan-700";
}

/** Montant fiat avec 2 décimales fixes (présentation de facture). */
function money(amount: string | number, currency: string): string {
  const value = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(value)) return `— ${currency}`;
  return `${new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)} ${currency}`;
}

function Field({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-0.5">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd
        className={`min-w-0 text-right font-medium text-slate-800 ${
          mono ? "break-all font-mono text-[10px]" : "text-[11px]"
        }`}
      >
        {children}
      </dd>
    </div>
  );
}

function DateItem({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <p className="text-slate-500">{label}</p>
      <p className="mt-0.5 font-semibold text-slate-800">{fmtDate(value)}</p>
    </div>
  );
}

/**
 * Document de facture A4 — rendu sur la page /orders/[reference]/invoice.
 * Conçu pour l'impression papier / PDF : feuille blanche, typographie sobre,
 * montants, références de paiement et preuves de transfert clairement séparés.
 */
export function OrderInvoice({
  detail,
  customer,
}: {
  detail: OrderInvoiceDetail;
  customer: InvoiceCustomer | null;
}) {
  const { order, crypto, network, paymentAccount, submission, transfers, payouts } = detail;
  const symbol = crypto?.symbol ?? "";
  const isSell = order.side === "SELL";
  const transfer = transfers[0] ?? null;
  const payout = payouts[0] ?? null;
  const fiat = order.fiatCurrency;

  // Montant hors frais (brut) : BUY = total payé − frais ; SELL = net reçu + frais.
  const gross = formatDec(
    isSell
      ? addDec(parseDec(order.totalFiatAmount), parseDec(order.feeAmount))
      : subDec(parseDec(order.totalFiatAmount), parseDec(order.feeAmount)),
    2,
  );

  const paid = PAID_STATUSES.has(order.status);
  const docTitle = paid ? "Facture" : "Récapitulatif de commande";
  const statusLabel = STATUS_LABELS[order.status] ?? order.status;
  const kycLabel =
    customer?.kyc_status === "APPROVED"
      ? "Vérifiée"
      : customer?.kyc_status === "PENDING"
        ? "En cours"
        : "Non requise";
  const transferLink = transfer?.explorerUrl ??
    (network && transfer?.txid ? `https://${network.explorerBaseUrl}${transfer.txid}` : null);
  const depositLink =
    network && order.depositTxid ? `https://${network.explorerBaseUrl}${order.depositTxid}` : null;
  const issuedAt = fmtDate(new Date().toISOString());

  return (
    <article className="invoice-sheet text-slate-900" id="invoice">
      {/* En-tête */}
      <div className="flex items-start justify-between gap-6">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-lg font-black text-accent-400">
            MG
          </div>
          <div>
            <p className="text-xl font-black tracking-tight text-navy-900">{ISSUER.brand}</p>
            <p className="text-xs font-medium text-slate-500">{ISSUER.tagline}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-2xl font-black tracking-tight text-navy-900">{docTitle}</p>
          <p className="mt-1 font-mono text-xs font-bold text-accent-600">N° {order.reference}</p>
          <p className="mt-1 text-[11px] text-slate-500">Émise le {issuedAt}</p>
          <span
            className={`mt-2 inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusTone(order.status)}`}
          >
            {statusLabel}
          </span>
        </div>
      </div>

      <div className="mt-4 h-1 w-full rounded-full bg-gradient-to-r from-navy-900 via-accent-600 to-accent-400" />

      {/* Émetteur / client */}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-semibold text-slate-500">Émetteur</p>
          <p className="mt-1 text-sm font-bold text-slate-900">{ISSUER.legalName}</p>
          <p className="text-xs text-slate-600">
            {ISSUER.address} · {ISSUER.email}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold text-slate-500">Facturé à</p>
          <p className="mt-1 text-sm font-bold text-slate-900">
            {customer?.full_name ?? "Client MG-Exchange"}
          </p>
          {customer?.email && <p className="text-xs text-slate-600">{customer.email}</p>}
          {customer?.phone && <p className="text-xs text-slate-600">{customer.phone}</p>}
          <p className="mt-2 text-[11px] text-slate-500">Vérification d&apos;identité : {kycLabel}</p>
        </div>
      </div>

      {/* Références de la commande */}
      <div className="mt-4 grid grid-cols-2 gap-4 border-y border-slate-200 py-3 text-xs sm:grid-cols-4">
        <div>
          <p className="text-slate-500">Référence</p>
          <p className="mt-0.5 break-all font-mono font-bold text-slate-900">{order.reference}</p>
        </div>
        <div>
          <p className="text-slate-500">Opération</p>
          <p className="mt-0.5 font-semibold text-slate-900">
            {isSell ? "Vente de crypto" : "Achat de crypto"}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Réseau</p>
          <p className="mt-0.5 font-semibold text-slate-900">
            {network ? `${network.name} (${network.code})` : "—"}
          </p>
        </div>
        <div>
          <p className="text-slate-500">Date de commande</p>
          <p className="mt-0.5 font-semibold text-slate-900">{fmtDate(order.createdAt)}</p>
        </div>
      </div>

      {/* Détail de l'opération */}
      <div className="mt-4">
        <h2 className="text-sm font-bold text-slate-900">Détail de l&apos;opération</h2>
        <table className="mt-2 w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-300 text-[11px] text-slate-500">
              <th className="py-2 pr-3 text-left font-semibold">Description</th>
              <th className="whitespace-nowrap px-3 py-2 text-right font-semibold">Quantité</th>
              <th className="whitespace-nowrap px-3 py-2 text-right font-semibold">Prix unitaire</th>
              <th className="whitespace-nowrap py-2 pl-3 text-right font-semibold">Montant</th>
            </tr>
          </thead>
          <tbody className="text-slate-800">
            <tr className="border-b border-slate-100">
              <td className="py-2 pr-3 align-top">
                <p className="font-semibold text-slate-900">
                  {isSell ? "Vente de cryptomonnaie" : "Achat de cryptomonnaie"}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {crypto?.name ?? symbol} ({symbol})
                </p>
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">
                {fmtCrypto(order.cryptoAmount, symbol)}
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">
                {money(order.rate, fiat)}
              </td>
              <td className="whitespace-nowrap py-2 pl-3 text-right align-top font-semibold tabular-nums">
                {money(gross, fiat)}
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-3" colSpan={3}>
                Frais de service
              </td>
              <td className="whitespace-nowrap py-2 pl-3 text-right tabular-nums">
                {money(order.feeAmount, fiat)}
              </td>
            </tr>
          </tbody>
        </table>

        <div className="mt-3 flex justify-end">
          <dl className="w-full max-w-[280px] space-y-1 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Sous-total</dt>
              <dd className="tabular-nums text-slate-800">{money(gross, fiat)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-slate-500">Frais de service</dt>
              <dd className="tabular-nums text-slate-800">{money(order.feeAmount, fiat)}</dd>
            </div>
            <div className="mt-2 flex justify-between gap-4 rounded-lg bg-navy-900 px-3 py-2 text-sm font-black text-white">
              <dt>{isSell ? "Montant net à recevoir" : "Total à payer"}</dt>
              <dd className="tabular-nums">{money(order.totalFiatAmount, fiat)}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Paiement / règlement */}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-3">
          <h3 className="text-xs font-bold text-slate-900">
            {isSell ? "Dépôt crypto" : "Paiement Mobile Money"}
          </h3>
          {isSell ? (
            <dl className="mt-2 space-y-1">
              <Field label="Réseau">{network?.name ?? "—"}</Field>
              <Field label="Adresse de dépôt" mono>
                {order.walletAddress || "—"}
              </Field>
              <Field label="Quantité déposée">
                {fmtCrypto(order.depositAmount ?? order.cryptoAmount, symbol)}
              </Field>
              <Field label="TXID de dépôt" mono>
                {order.depositTxid ? (
                  depositLink ? (
                    <a href={depositLink} target="_blank" rel="noopener noreferrer">
                      {order.depositTxid}
                    </a>
                  ) : (
                    order.depositTxid
                  )
                ) : (
                  "En attente"
                )}
              </Field>
            </dl>
          ) : (
            <dl className="mt-2 space-y-1">
              {paymentAccount && (
                <div className="mb-1 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
                  <p className="font-semibold text-slate-800">
                    {paymentAccount.methodName}
                    {paymentAccount.label ? ` · ${paymentAccount.label}` : ""}
                  </p>
                  <p>
                    Bénéficiaire : {paymentAccount.accountHolderName} · N°{" "}
                    {paymentAccount.accountNumber}
                  </p>
                </div>
              )}
              {submission ? (
                <>
                  <Field label="Référence de paiement" mono>
                    {submission.transactionReference}
                  </Field>
                  <Field label="Expéditeur">
                    {submission.senderName ? `${submission.senderName} · ` : ""}
                    {submission.senderNumber}
                  </Field>
                  <Field label="Date du paiement">{fmtDate(submission.paidAt)}</Field>
                  <Field label="Montant déclaré">
                    {money(submission.declaredAmount, submission.currency)}
                  </Field>
                </>
              ) : (
                <p className="mt-2 text-[11px] text-slate-500">
                  Paiement en attente
                  {order.paymentDeadline ? ` — échéance ${fmtDate(order.paymentDeadline)}` : ""}.
                </p>
              )}
            </dl>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 p-3">
          <h3 className="text-xs font-bold text-slate-900">
            {isSell ? "Versement Mobile Money" : "Livraison crypto"}
          </h3>
          {isSell ? (
            <dl className="mt-2 space-y-1">
              <Field label="Bénéficiaire">{customer?.full_name ?? "Client MG-Exchange"}</Field>
              <Field label="Numéro Mobile Money">{order.payoutMomoNumber ?? "—"}</Field>
              <Field label="Opérateur">{order.payoutMomoOperator ?? "—"}</Field>
              <Field label="Montant net">{money(order.totalFiatAmount, fiat)}</Field>
              {payout ? (
                <>
                  <Field label="Référence opérateur" mono>
                    {payout.momoReference}
                  </Field>
                  <Field label="Statut du versement">{payout.status}</Field>
                  <Field label="Versé le">{fmtDate(payout.confirmedAt ?? payout.sentAt)}</Field>
                </>
              ) : (
                <p className="mt-2 text-[11px] text-slate-500">Versement en attente.</p>
              )}
            </dl>
          ) : (
            <dl className="mt-2 space-y-1">
              <Field label="Adresse destinataire" mono>
                {order.walletAddress || "—"}
              </Field>
              <Field label="Quantité livrée">{fmtCrypto(order.cryptoReceived, symbol)}</Field>
              {transfer ? (
                <>
                  <Field label="TXID" mono>
                    {transferLink ? (
                      <a href={transferLink} target="_blank" rel="noopener noreferrer">
                        {transfer.txid}
                      </a>
                    ) : (
                      transfer.txid
                    )}
                  </Field>
                  <Field label="Confirmations">
                    {transfer.confirmations} / {transfer.requiredConfirmations}
                  </Field>
                  <Field label="Envoyé le">{fmtDate(transfer.sentAt)}</Field>
                </>
              ) : (
                <p className="mt-2 text-[11px] text-slate-500">Transfert en attente.</p>
              )}
            </dl>
          )}
        </div>
      </div>

      {/* Dates clés */}
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-4">
        <DateItem label="Commande créée" value={order.createdAt} />
        <DateItem
          label={isSell ? "Dépôt confirmé" : "Paiement reçu"}
          value={order.receivedAt}
        />
        <DateItem
          label={isSell ? "Versement effectué" : "Transfert cryptos"}
          value={isSell ? (payout?.sentAt ?? null) : (transfer?.sentAt ?? null)}
        />
        <DateItem label="Commande terminée" value={order.completedAt} />
      </div>

      {/* Pied de facture */}
      <footer className="mt-4 border-t border-slate-200 pt-3 text-[10px] leading-relaxed text-slate-500">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <p className="max-w-[70%]">
            Merci de votre confiance. Facture générée automatiquement à partir des données de votre
            commande MG-Exchange ; montants exprimés en {fiat}, taux figé à la création.
          </p>
          <p className="shrink-0 text-left sm:text-right">
            Émise le {issuedAt}
            <br />
            {order.reference}
          </p>
        </div>
        <p className="mt-3">
          {ISSUER.legalName} · {ISSUER.address} · {ISSUER.email}
        </p>
        <p className="mt-1">
          Document électronique — aucune signature requise. Support : précisez la référence{" "}
          {order.reference}.
        </p>
      </footer>
    </article>
  );
}
