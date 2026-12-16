import type { OrderStatus } from "@/lib/domain/status";

/** Lignes de base de données (extraites du schéma SQL). */

export interface UserRow {
  id: string;
  email: string;
  phone: string | null;
  full_name: string | null;
  country: string | null;
  status: "ACTIVE" | "SUSPENDED" | "CLOSED";
  kyc_status: "NOT_REQUIRED" | "PENDING" | "APPROVED" | "REJECTED";
  created_at: string;
  updated_at: string;
}

export interface UserProfileRow {
  user_id: string;
  date_of_birth: string | null;
  city: string | null;
  address: string | null;
  preferred_language: "fr" | "en" | "sw";
  preferred_currency: string;
  avatar_url: string | null;
}

export interface CryptocurrencyRow {
  id: string;
  symbol: string;
  name: string;
  decimals: number;
  min_order_amount: string;
  max_order_amount: string | null;
  is_active: boolean;
  sort_order: number;
}

export interface NetworkRow {
  id: string;
  code: string;
  name: string;
  chain_type: "EVM" | "BTC" | "TRON" | "SOL";
  chain_id: string | null;
  explorer_base_url: string;
  confirmations_required: number;
  avg_block_seconds: number;
  is_active: boolean;
}

export interface CryptoNetworkRow {
  id: string;
  crypto_id: string;
  network_id: string;
  contract_address: string | null;
  min_transfer: string;
  max_transfer: string | null;
  is_active: boolean;
}

export interface ExchangeOrderRow {
  id: string;
  reference: string;
  user_id: string;
  side: "BUY" | "SELL";
  crypto_id: string;
  network_id: string;
  crypto_amount: string;
  crypto_received: string;
  wallet_address: string;
  wallet_address_confirmed: boolean;
  fiat_currency: string;
  rate: string;
  rate_id: string | null;
  fee_id: string | null;
  fee_amount: string;
  total_fiat_amount: string;
  status: OrderStatus;
  payment_account_id: string | null;
  payment_deadline: string | null;
  received_at: string | null;
  completed_at: string | null;
  locked_at: string | null;
  /** VENTE : numéro Mobile Money du client à créditer */
  payout_momo_number: string | null;
  /** VENTE : opérateur de réception (MTN, AIRTEL…) */
  payout_momo_operator: string | null;
  /** VENTE : TXID du dépôt crypto (déclaré/vérifié) */
  deposit_txid: string | null;
  /** VENTE : montant crypto réellement reçu (saisie admin) */
  deposit_amount: string | null;
  /** VENTE : fin de garantie du taux */
  rate_expires_at: string | null;
  /** Snapshot jsonb : crypto_symbol, network_code, fee_percentage, demo… */
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

/** Adresse de dépôt de la plateforme (par réseau) — flux VENTE. */
export interface DepositAddressRow {
  id: string;
  network_id: string;
  address: string;
  label: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** Crédit Mobile Money effectué (flux VENTE) — preuve d'envoi réel. */
export interface FiatPayoutRow {
  id: string;
  order_id: string;
  amount_fiat: string;
  currency: string;
  momo_number: string;
  momo_operator: string;
  momo_reference: string;
  status: "PENDING" | "BROADCAST" | "CONFIRMED" | "FAILED";
  sent_by: string | null;
  sent_at: string | null;
  confirmed_at: string | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaymentAccountRow {
  id: string;
  payment_method_id: string;
  label: string;
  account_number: string;
  account_holder_name: string;
  country: string;
  currency: string;
  instructions: string | null;
  is_active: boolean;
}

export interface PaymentMethodRow {
  id: string;
  code: string;
  name: string;
  countries: string[];
  currencies: string[];
  is_active: boolean;
  sort_order: number;
}

export interface PaymentSubmissionRow {
  id: string;
  order_id: string;
  sender_number: string;
  sender_name: string | null;
  transaction_reference: string;
  paid_at: string;
  declared_amount: string;
  currency: string;
  confirmation_declared: boolean;
  status: "PENDING" | "UNDER_REVIEW" | "ACCEPTED" | "REJECTED" | "SUPERSEDED";
  submitted_at: string;
}

export interface PaymentProofRow {
  id: string;
  submission_id: string;
  storage_path: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  created_at: string;
}

export interface PaymentVerificationRow {
  id: string;
  order_id: string;
  submission_id: string | null;
  admin_id: string;
  level: "DOCUMENTARY" | "FINANCIAL";
  decision: string;
  justification: string;
  amount_received: string | null;
  verified_reference: string | null;
  created_at: string;
}

export interface StatusHistoryRow {
  id: number;
  order_id: string;
  from_status: OrderStatus | null;
  to_status: OrderStatus;
  actor_id: string | null;
  actor_role: string;
  comment: string | null;
  created_at: string;
}

export interface CryptoTransferRow {
  id: string;
  order_id: string;
  crypto_id: string;
  network_id: string;
  quantity: string;
  from_address: string;
  to_address: string;
  txid: string;
  status: "PENDING" | "BROADCAST" | "CONFIRMED" | "FAILED";
  sent_by: string | null;
  sent_at: string;
  confirmations: number;
  required_confirmations: number;
  proof_path: string | null;
  failure_reason: string | null;
}

export interface BlockchainTxRow {
  id: string;
  transfer_id: string;
  txid: string;
  network_id: string;
  block_number: string | null;
  confirmations: number;
  required_confirmations: number;
  status: "SEEN" | "CONFIRMING" | "CONFIRMED" | "FAILED" | "DROPPED";
  explorer_url: string | null;
  last_checked_at: string | null;
}

export interface NotificationRow {
  id: number;
  user_id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  channel: "IN_APP" | "EMAIL" | "SMS" | "WHATSAPP";
  read_at: string | null;
  created_at: string;
}

export interface AdminUserRow {
  id: string;
  auth_user_id: string;
  full_name: string;
  role_id: string;
  is_active: boolean;
  totp_enabled: boolean;
  totp_secret_enc: string | null;
  last_login_at: string | null;
}

/** Acteur d'une opération — traçabilité. */
export interface Actor {
  /** auth.users.id */
  id: string;
  role: "USER" | "ADMIN" | "OPERATOR" | "SUPERVISOR" | "SYSTEM";
  /** admin_users.id (FK sur les tables d'audit opérationnelles) */
  adminId?: string;
  fullName?: string | null;
  permissions?: Set<string>;
}

/** Contexte administrateur chargé (rôle, permissions RBAC, état 2FA). */
export interface AdminContext {
  adminId: string;
  authUserId: string;
  fullName: string | null;
  roleCode: string;
  roleName: string;
  permissions: Set<string>;
  totpEnabled: boolean;
  isActive: boolean;
}

/** Jeton d'appareil (push FCM) —1 ligne =1 appareil enregistré. */
export interface DeviceTokenRow {
  id: string;
  user_id: string;
  token: string;
  platform: "ANDROID" | "IOS" | "WEB";
  enabled: boolean;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

/** Tentative de notification sortante (WHATSAPP / PUSH) — observabilité. */
export interface NotificationDeliveryRow {
  id: string;
  user_id: string;
  channel: "WHATSAPP" | "PUSH";
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  status: "PENDING" | "SENT" | "FAILED" | "SKIPPED";
  provider_message_id: string | null;
  error: string | null;
  attempts: number;
  created_at: string;
  updated_at: string;
}

/** Dépôt PawaPay (ACHAT) — notre UUIDv4 = idempotence côté provider. */
export interface PawapayDepositRow {
  id: string;
  order_id: string;
  deposit_id: string;
  amount: string;
  currency: string;
  phone_number: string;
  provider: string | null;
  status:
    | "INITIATED"
    | "ACCEPTED"
    | "SUBMITTED"
    | "COMPLETED"
    | "FAILED"
    | "REJECTED"
    | "NOT_FOUND";
  failure_reason: Record<string, unknown> | null;
  provider_transaction_id: string | null;
  requested_at: string;
  completed_at: string | null;
  last_payload: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}
