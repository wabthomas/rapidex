/**
 * Machine à états des commandes — miroir applicatif du seed SQL
 * `order_status_transitions`. La base applique la vérité (trigger) ;
 * ce module sert au rendu UI et aux tests.
 */

export const ORDER_STATUSES = [
  "DRAFT",
  "PAYMENT_PENDING",
  "PAYMENT_SUBMITTED",
  "PAYMENT_UNDER_REVIEW",
  "PAYMENT_RECEIVED",
  "CRYPTO_PROCESSING",
  "CRYPTO_BROADCAST",
  "BLOCKCHAIN_CONFIRMING",
  "COMPLETED",
  "REJECTED",
  "DISPUTED",
  "REFUND_PENDING",
  "REFUNDED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface TransitionRule {
  from: OrderStatus;
  to: OrderStatus;
  permission: string | null;
  requiresComment: boolean;
  isSystem: boolean;
  description: string;
}

/** Transitions autorisées — source : migration 0002 (seed). */
export const TRANSITIONS: TransitionRule[] = [
  { from: "DRAFT", to: "PAYMENT_PENDING", permission: null, requiresComment: false, isSystem: false, description: "Client confirme la commande → instructions de paiement" },
  { from: "DRAFT", to: "REJECTED", permission: "orders.cancel", requiresComment: true, isSystem: false, description: "Annulation de la commande avant paiement" },
  { from: "PAYMENT_PENDING", to: "PAYMENT_SUBMITTED", permission: null, requiresComment: false, isSystem: false, description: "Dépôt de la preuve de paiement" },
  { from: "PAYMENT_PENDING", to: "REJECTED", permission: "orders.cancel", requiresComment: true, isSystem: true, description: "Expiration du délai de paiement (système)" },
  { from: "PAYMENT_SUBMITTED", to: "PAYMENT_UNDER_REVIEW", permission: "payments.review", requiresComment: false, isSystem: false, description: "Ouverture du dossier de vérification" },
  { from: "PAYMENT_SUBMITTED", to: "DISPUTED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Anomalie signalée sur la soumission" },
  { from: "PAYMENT_UNDER_REVIEW", to: "PAYMENT_SUBMITTED", permission: "payments.decide", requiresComment: true, isSystem: false, description: "Complément d'information demandé au client" },
  { from: "PAYMENT_UNDER_REVIEW", to: "PAYMENT_RECEIVED", permission: "payments.confirm", requiresComment: true, isSystem: false, description: "Confirmation financière des fonds reçus" },
  { from: "PAYMENT_UNDER_REVIEW", to: "REJECTED", permission: "payments.decide", requiresComment: true, isSystem: false, description: "Rejet du paiement (motif obligatoire)" },
  { from: "PAYMENT_UNDER_REVIEW", to: "DISPUTED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Anomalie détectée → litige" },
  { from: "PAYMENT_RECEIVED", to: "CRYPTO_PROCESSING", permission: "transfers.execute", requiresComment: false, isSystem: false, description: "Opérateur démarre l'exécution du transfert" },
  { from: "PAYMENT_RECEIVED", to: "DISPUTED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Litige après réception des fonds" },
  { from: "PAYMENT_RECEIVED", to: "REFUND_PENDING", permission: "refunds.request", requiresComment: true, isSystem: false, description: "Remboursement demandé" },
  { from: "CRYPTO_PROCESSING", to: "CRYPTO_BROADCAST", permission: "transfers.record", requiresComment: false, isSystem: false, description: "TXID enregistré, transaction diffusée" },
  { from: "CRYPTO_PROCESSING", to: "DISPUTED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Échec ou erreur détectée avant diffusion" },
  { from: "CRYPTO_BROADCAST", to: "BLOCKCHAIN_CONFIRMING", permission: "transfers.track", requiresComment: false, isSystem: false, description: "Transaction vue par le réseau, confirmations en cours" },
  { from: "CRYPTO_BROADCAST", to: "CRYPTO_PROCESSING", permission: "transfers.execute", requiresComment: true, isSystem: false, description: "Échec de transaction → nouvelle tentative" },
  { from: "CRYPTO_BROADCAST", to: "DISPUTED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Transaction échouée ou bloquée" },
  { from: "BLOCKCHAIN_CONFIRMING", to: "COMPLETED", permission: null, requiresComment: false, isSystem: true, description: "Nombre de confirmations requis atteint (système)" },
  { from: "BLOCKCHAIN_CONFIRMING", to: "DISPUTED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Confirmations bloquées / réorg / échec" },
  { from: "DISPUTED", to: "REFUND_PENDING", permission: "refunds.request", requiresComment: true, isSystem: false, description: "Litige → remboursement en cours" },
  { from: "DISPUTED", to: "CRYPTO_PROCESSING", permission: "transfers.execute", requiresComment: true, isSystem: false, description: "Litige résolu → reprise de l'envoi" },
  { from: "DISPUTED", to: "COMPLETED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Litige résolu sans impact → commande finalisée" },
  { from: "REJECTED", to: "DISPUTED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Client conteste le rejet" },
  { from: "REJECTED", to: "REFUND_PENDING", permission: "refunds.request", requiresComment: true, isSystem: false, description: "Fonds reçus malgré rejet → remboursement" },
  { from: "REFUND_PENDING", to: "REFUNDED", permission: "refunds.execute", requiresComment: true, isSystem: false, description: "Remboursement effectué" },
  { from: "REFUND_PENDING", to: "PAYMENT_RECEIVED", permission: "refunds.request", requiresComment: true, isSystem: false, description: "Remboursement annulé → validation du paiement" },
  { from: "REFUND_PENDING", to: "CRYPTO_PROCESSING", permission: "transfers.execute", requiresComment: true, isSystem: false, description: "Remboursement annulé → exécution crypto" },
  { from: "COMPLETED", to: "DISPUTED", permission: "disputes.manage", requiresComment: true, isSystem: false, description: "Contestation après complétion" },
];

const TRANSITION_INDEX = new Map(
  TRANSITIONS.map((t) => [`${t.from}->${t.to}`, t] as const),
);

export function getTransition(from: OrderStatus, to: OrderStatus): TransitionRule | null {
  return TRANSITION_INDEX.get(`${from}->${to}`) ?? null;
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return getTransition(from, to) !== null;
}

/** Transitions possibles depuis un statut (pour l'UI admin). */
export function transitionsFrom(from: OrderStatus): TransitionRule[] {
  return TRANSITIONS.filter((t) => t.from === from);
}

/** Libellés français. */
export const STATUS_LABELS: Record<OrderStatus, string> = {
  DRAFT: "Brouillon",
  PAYMENT_PENDING: "En attente de paiement",
  PAYMENT_SUBMITTED: "Justificatif déposé",
  PAYMENT_UNDER_REVIEW: "Vérification en cours",
  PAYMENT_RECEIVED: "Paiement confirmé",
  CRYPTO_PROCESSING: "Préparation du transfert",
  CRYPTO_BROADCAST: "Crypto diffusée",
  BLOCKCHAIN_CONFIRMING: "Confirmations réseau",
  COMPLETED: "Terminée",
  REJECTED: "Rejetée",
  DISPUTED: "Litige",
  REFUND_PENDING: "Remboursement en cours",
  REFUNDED: "Remboursée",
};

/** Couleurs de badge (classes Tailwind). */
export const STATUS_COLORS: Record<OrderStatus, string> = {
  DRAFT: "bg-slate-500/20 text-slate-300",
  PAYMENT_PENDING: "bg-orange-500/20 text-orange-300",
  PAYMENT_SUBMITTED: "bg-amber-500/20 text-amber-300",
  PAYMENT_UNDER_REVIEW: "bg-cyan-500/20 text-cyan-300",
  PAYMENT_RECEIVED: "bg-emerald-500/20 text-emerald-300",
  CRYPTO_PROCESSING: "bg-blue-500/20 text-blue-300",
  CRYPTO_BROADCAST: "bg-indigo-500/20 text-indigo-300",
  BLOCKCHAIN_CONFIRMING: "bg-violet-500/20 text-violet-300",
  COMPLETED: "bg-green-500/20 text-green-300",
  REJECTED: "bg-red-500/20 text-red-300",
  DISPUTED: "bg-rose-500/20 text-rose-300",
  REFUND_PENDING: "bg-orange-500/20 text-orange-300",
  REFUNDED: "bg-slate-600/40 text-slate-300",
};

/**
 * Étapes visibles sur la timeline client — 4 étapes regroupant les statuts
 * internes (la machine à états complète reste inchangée pour l'audit et la
 * sécurité). Le client ne voit que la progression simplifiée.
 */
export const CLIENT_STEPS: { label: string; statuses: OrderStatus[] }[] = [
  { label: "Paiement", statuses: ["PAYMENT_PENDING"] },
  { label: "Vérification", statuses: ["PAYMENT_SUBMITTED", "PAYMENT_UNDER_REVIEW"] },
  {
    label: "Envoi crypto",
    statuses: ["PAYMENT_RECEIVED", "CRYPTO_PROCESSING", "CRYPTO_BROADCAST", "BLOCKCHAIN_CONFIRMING"],
  },
  { label: "Terminée", statuses: ["COMPLETED"] },
];

export function clientStepIndex(status: OrderStatus): number {
  return CLIENT_STEPS.findIndex((step) => step.statuses.includes(status));
}

export function isTerminal(status: OrderStatus): boolean {
  return status === "COMPLETED" || status === "REFUNDED";
}

export function isRejectedFamily(status: OrderStatus): boolean {
  return status === "REJECTED" || status === "REFUND_PENDING" || status === "REFUNDED";
}

export function isDisputed(status: OrderStatus): boolean {
  return status === "DISPUTED";
}
