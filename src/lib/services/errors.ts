/** Erreurs applicatives centralisées → réponses API normalisées. */

export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (msg: string, details?: Record<string, unknown>) =>
  new AppError(400, "BAD_REQUEST", msg, details);

export const unauthorized = (msg = "Authentification requise") =>
  new AppError(401, "UNAUTHORIZED", msg);

export const forbidden = (msg = "Accès refusé") => new AppError(403, "FORBIDDEN", msg);

export const notFound = (msg = "Ressource introuvable") => new AppError(404, "NOT_FOUND", msg);

export const conflict = (code: string, msg: string) => new AppError(409, code, msg);

export const rateLimited = (msg = "Trop de tentatives, réessayez plus tard") =>
  new AppError(429, "RATE_LIMITED", msg);

export const serverError = (msg = "Erreur interne") => new AppError(500, "SERVER_ERROR", msg);

/** Traduit une erreur Postgres en erreur applicative lisible. */
export function fromPostgresError(err: unknown): AppError | null {
  if (!err || typeof err !== "object") return null;
  const e = err as { code?: string; message?: string };
  if (e.code === "23505") {
    // Violation d'unicité — le nom de contrainte/index donne le contexte
    const msg = e.message ?? "";
    if (msg.includes("uq_transfer_txid")) return conflict("TXID_ALREADY_USED", "Ce TXID est déjà enregistré sur une autre opération");
    if (msg.includes("payment_claims") || msg.includes("reference_norm"))
      return conflict("PAYMENT_ALREADY_USED", "Cette référence de paiement est déjà utilisée sur une autre commande");
    if (msg.includes("uq_submission_active"))
      return conflict("SUBMISSION_EXISTS", "Un justificatif est déjà en attente pour cette commande");
    if (msg.includes("uq_transfer_active_order"))
      return conflict("TRANSFER_ACTIVE", "Un transfert est déjà en cours pour cette commande");
    if (msg.includes("uq_transfer_confirmed_order"))
      return conflict("TRANSFER_CONFIRMED", "Cette commande a déjà un transfert confirmé");
    if (msg.includes("uq_dispute_open"))
      return conflict("DISPUTE_EXISTS", "Un litige est déjà ouvert pour cette commande");
    if (msg.includes("uq_refund_pending"))
      return conflict("REFUND_EXISTS", "Un remboursement est déjà en attente pour cette commande");
    if (msg.includes("uq_kyc_one_pending"))
      return conflict("KYC_PENDING", "Une vérification d'identité est déjà en cours");
    if (msg.includes("uq_users_email_lower"))
      return conflict("EMAIL_TAKEN", "Un compte existe déjà avec cet email");
    return conflict("ALREADY_EXISTS", "Cette valeur existe déjà");
  }
  if (e.code === "23514") {
    const msg = e.message ?? "";
    if (msg.includes("requires_comment") || msg.includes("justification") || msg.includes("commentaire"))
      return badRequest("Un commentaire/justification est obligatoire pour cette décision");
    if (msg.includes("Transition de statut non autorisée"))
      return conflict("INVALID_TRANSITION", "Cette transition de statut n'est pas autorisée");
    if (msg.includes("verrouillée"))
      return conflict("ORDER_LOCKED", "Commande verrouillée après validation financière : modification interdite");
    if (msg.includes("non équilibrée"))
      return serverError("Écriture comptable non équilibrée — opération refusée");
    return badRequest("Contrainte de validation violée", { detail: msg });
  }
  if (e.code === "P0001") {
    // raise exception plpgsql
    const msg = e.message ?? "";
    if (msg.includes("Transition de statut non autorisée"))
      return conflict("INVALID_TRANSITION", "Cette transition de statut n'est pas autorisée");
    if (msg.includes("commentaire") || msg.includes("justification"))
      return badRequest("Un commentaire/justification est obligatoire pour cette décision");
    if (msg.includes("verrouillée"))
      return conflict("ORDER_LOCKED", "Commande verrouillée après validation financière");
    if (msg.includes("non équilibrée"))
      return serverError("Écriture comptable non équilibrée — opération refusée");
    return badRequest(msg);
  }
  return null;
}
