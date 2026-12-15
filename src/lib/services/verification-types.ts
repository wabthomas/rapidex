/** Types des décisions de vérification (alignés sur l'énum SQL). */

export type VerificationLevel = "DOCUMENTARY" | "FINANCIAL";

export type PaymentDecision =
  | "CONFIRMED"
  | "NOT_FOUND"
  | "AMOUNT_MISMATCH"
  | "INCONSISTENT"
  | "SUSPICIOUS"
  | "DUPLICATE"
  | "INFO_REQUESTED"
  | "REJECTED";

export const DECISION_LABELS: Record<PaymentDecision, string> = {
  CONFIRMED: "Paiement confirmé",
  NOT_FOUND: "Paiement introuvable",
  AMOUNT_MISMATCH: "Montant incorrect",
  INCONSISTENT: "Informations incohérentes",
  SUSPICIOUS: "Justificatif suspect",
  DUPLICATE: "Paiement déjà utilisé",
  INFO_REQUESTED: "Demande de complément d'information",
  REJECTED: "Rejet (autre motif)",
};
