# MG-Exchange — Schéma de base de données

> Source de vérité : `supabase/migrations/0001…0005*.sql` (appliquées sur le projet
> Supabase `mg-exchange`, Postgres 17). Ce document décrit le schéma **MVP** —
> 32 tables publiques, conçu pour évoluer vers l'automatisation (paiements,
> vérification, transferts blockchain) sans rupture.

---

## 1. Vue d'ensemble

```
IDENTITÉ          CATALOGUE & PRIX           COMMANDES                PAIEMENTS
──────────        ─────────────────          ────────────────         ─────────────────────
auth.users   →    cryptocurrencies           exchange_orders     ←    payment_accounts
public.users      blockchain_networks            │  │  │              payment_methods
user_profiles     crypto_networks                │  │  │              payment_submissions
admin_users       exchange_rates                 │  │  └──→ payment_verifications
roles             fees                           │  │       payment_claims (anti-doublon)
permissions       settings                       │  └──────→ order_status_histories
identity_verifications                          │
                                                ├────────→ crypto_transfers
EXÉCUTION / FINANCES                             │              └── blockchain_transactions
───────────────────                              │
blockchain_tx_status (enum)                      └────────→ disputes / refunds
ledger_accounts                                  notifications
ledger_entries (partie double, équilibrée)       audit_logs
```

---

## 2. Énumérations (types Postgres)

| Type | Valeurs |
|---|---|
| `order_status` | `DRAFT, PAYMENT_PENDING, PAYMENT_SUBMITTED, PAYMENT_UNDER_REVIEW, PAYMENT_RECEIVED, CRYPTO_PROCESSING, CRYPTO_BROADCAST, BLOCKCHAIN_CONFIRMING, COMPLETED, REJECTED, DISPUTED, REFUND_PENDING, REFUNDED` (13) |
| `order_side` | `BUY, SELL` (SELL réservé à une phase future) |
| `payment_decision` | `CONFIRMED, NOT_FOUND, AMOUNT_MISMATCH, INCONSISTENT, SUSPICIOUS, DUPLICATE, INFO_REQUESTED, REJECTED` |
| `verification_level` | `DOCUMENTARY, FINANCIAL` |
| `submission_status` | `PENDING, UNDER_REVIEW, ACCEPTED, REJECTED, SUPERSEDED` |
| `kyc_status` | `NOT_REQUIRED, PENDING, APPROVED, REJECTED` |
| `transfer_status` | `PENDING, BROADCAST, CONFIRMED, FAILED` |
| `blockchain_tx_status` | `SEEN, CONFIRMING, CONFIRMED, FAILED, DROPPED` |
| `dispute_status` | `OPEN, UNDER_REVIEW, RESOLVED, REJECTED` |
| `refund_status` | `PENDING, APPROVED, REJECTED, COMPLETED` |
| `user_status` | `ACTIVE, SUSPENDED, CLOSED` |
| `ledger_direction` / `ledger_account_type` | `DEBIT, CREDIT` / `ASSET, LIABILITY, EQUITY, INCOME, EXPENSE` |

---

## 3. Tables d'identité et de rôle

| Table | Rôle | Points clés |
|---|---|---|
| `auth.users` | Auth Supabase (managed) | Email/mot de passe, sessions, refresh tokens (rotation + réutilisation 10 s) |
| `users` | Profil applicatif | FK `auth.users.id` ; `kyc_status`, `status` (suspension), index `lower(email)` unique |
| `user_profiles` | Préférences | Langue (`fr/en/sw`), devise (`RWF`), ville, avatar |
| `admin_users` | Comptes admin | `auth_user_id` unique, `role_id` → roles, `totp_enabled`, `totp_secret_enc` (AES-256-GCM, jamais en clair) |
| `roles` | Rôles RBAC | `ADMIN`, `OPERATOR`, `SUPERVISOR` (seed 0004) |
| `permissions` | 22 permissions | `orders.read`, `payments.confirm`, `payments.decide`, `transfers.execute`, `settings.manage`, `users.manage`, `kyc.review`, `audit.read`… |
| `role_permissions` | Matrice rôle↔permission | Référence de la RBAC appliquée par `adminGuard` |
| `identity_verifications` | KYC | 1 dossier `PENDING` max par utilisateur (index partiel unique), chemins fichiers dans le bucket privé `kyc-documents` |

## 4. Catalogue et tarification

| Table | Rôle |
|---|---|
| `cryptocurrencies` | `symbol` unique (USDT, BTC, ETH…), `decimals`, bornes de commande, `is_active`, `sort_order` |
| `blockchain_networks` | `code` unique (BTC, TRON, ETH, BSC, POLYGON, ARBITRUM, OPTIMISM, SOL), `chain_type`, `explorer_base_url`, `confirmations_required` |
| `crypto_networks` | Lien crypto↔network (+ `contract_address` pour les tokens), bornes de transfert, `unique(crypto_id, network_id)` |
| `exchange_rates` | Taux par crypto×devise (`quote_currency`), `rate`, `effective_from`/`effective_to` — taux actif = plus récent avec `effective_to` NULL |
| `fees` | `fee_type` (`PERCENTAGE/FIXED/HYBRID`), `value`, `min_amount`, `max_amount` — appliqués par la lib `pricing.ts` |
| `platform_settings` | Paires clé/valeur jsonb (délai de paiement, KYC au-dessus de…, min/max, `sell_rate_ttl_seconds`…) — lecture via `getSettings()` |

## 5. Commandes (cœur du domaine)

### `exchange_orders`
- `reference` : **`MGX-` + 12 hex aléatoires**, générée par trigger `trg_order_reference` (`generate_order_reference()`), `unique`, non prédictible.
- Montants : `crypto_amount`, `crypto_received` (arrondi décimal exact), `rate`, `fee_amount`, `total_fiat_amount` — `numeric`, jamais de `float`.
- `wallet_address` + `wallet_address_confirmed` (confirmation explicite du client avant instructions de paiement).
- `status` : machine à états validée par trigger (§6), `payment_deadline`, `received_at`, `completed_at`, `locked_at`.
- `metadata jsonb` : marqueur `demo` pour le jeu de démonstration, extensions futures.
- Index : `(user_id, created_at desc)`, `(status, created_at desc)`, `(reference)`.

### `order_status_transitions` (29 lignes, seed 0004)
Table **data-driven** des transitions : `(from_status, to_status, permission_code, requires_comment, is_system)`.
Exemples :
- `PAYMENT_UNDER_REVIEW → PAYMENT_RECEIVED` : permission `payments.confirm`, commentaire **obligatoire**.
- `CRYPTO_BROADCAST → BLOCKCHAIN_CONFIRMING` : système.
- Toute décision admin exige `requires_comment = true`.

### `order_status_histories`
Historisation **automatique** (trigger `AFTER UPDATE OF status`) : `from_status`, `to_status`, `actor_id`, `actor_role`, `comment`, `created_at`. Aucun changement de statut silencieux.

## 6. Triggers de garantie métier

| Trigger / fonction | Effet |
|---|---|
| `check_order_transition()` (BEFORE UPDATE) | Refuse toute transition absente de `order_status_transitions` ; exige le commentaire si requis ; vérifie les préconditions (paiement confirmé avant crypto, etc.) via GUC `app.actor_id/role/status_comment` positionnés par le RPC |
| `app_set_order_status(order_id, target, actor_id, role, comment)` | **Seul** chemin de changement de statut (grant `service_role`) — atomicité + historisation dans une transaction |
| `log_order_status_history()` | Écrit l'historique à chaque changement |
| `prevent_post_validation_mutation()` | Verrouille les champs financiers depuis `PAYMENT_RECEIVED` : **jamais de modification silencieuse après validation** |
| `trg_generate_order_reference` | Référence `MGX-` aléatoire si absente |
| `check_ledger_balanced()` | Chaque `ledger_group` doit être équilibré (Σ DEBIT = Σ CREDIT) — sinon `RAISE EXCEPTION` |

## 7. Paiements (parcours semi-manuel)

| Table | Rôle |
|---|---|
| `payment_methods` | 5 méthodes seed (MTN MoMo, Airtel Money, M-Pesa, Expresso, Moov) — opérateur, devise, pays |
| `payment_accounts` | Comptes bénéficiaires **configurables par l'admin** (numéro, titulaire, instructions, actif) |
| `payment_submissions` | Déclaration client : expéditeur, référence MoMo, `paid_at`, montant déclaré, devise, `confirmation_declared = true` (déclaration obligatoire), statut |
| `payment_proofs` | Capture écran : `path` (bucket privé `payment-proofs`), `sha256` (**détection de doublon de fichier**), MIME autorisé (JPEG/PNG/WEBP), taille ≤ 5 Mo, signature binaire vérifiée |
| `payment_verifications` | **Double validation admin** : `level` (`DOCUMENTARY`/`FINANCIAL`), `decision` (8 issues), `justification` obligatoire, `amount_received`, `verified_reference`, `verified_by`, `created_at` |
| `payment_claims` | **Anti-réutilisation de référence MoMo** : `reference_norm` **unique** — une référence de paiement ne peut être réclamée qu'une seule fois sur toute la plateforme |

## 8. Exécution crypto

| Table | Rôle |
|---|---|
| `crypto_transfers` | Saisie opérateur : `txid` (8–128, `txid_norm` unique → pas de réutilisation inter-ordres), `from_address`, `to_address` (doit être l'adresse de la commande), `quantity` (= `crypto_received`), `sent_by`, `confirmations`/`required_confirmations`, `proof_path` |
| `blockchain_transactions` | Suivi on-chain : `status` (`SEEN→CONFIRMING→CONFIRMED`), `explorer_url`, confirmations — **aucune clé privée stockée** |
| Index partiels | 1 seul transfert **actif** par commande, 1 seul transfert **confirmé** par commande |

## 9. Litiges, remboursements, notifications, audit

| Table | Rôle |
|---|---|
| `disputes` | `order_id`, `opened_by`, `reason`, `status` (`OPEN→UNDER_REVIEW→RESOLVED/REJECTED`), `resolution` **obligatoire** |
| `refunds` | Montant, devise, motif, `status` (`PENDING→APPROVED/REJECTED→COMPLETED`), `momo_reference` de remboursement, `executed_by` — exécution réservée au superviseur |
| `notifications` | 12 événements (commande, paiement, crypto, KYC, compte, support) ; canaux `IN_APP`/`EMAIL` ; `read_at` |
| `audit_logs` | Chaque action admin : `actor_id`, `actor_role`, `action`, `entity_type/entity_id`, `data jsonb`, `ip`, `created_at` — lecture seule pour les admins (`audit.read`) |

## 10. Comptabilité — partie double

| Table | Rôle |
|---|---|
| `ledger_accounts` | 6 comptes seed : `1010_MOMO_CASH` (actif), `1100_CRYPTO_INVENTORY`, `2010_CUSTOMER_PAYABLE`, `2015_OVERPAYMENT`, `4010_EXCHANGE_FEES`, `4900_REFUND_CLEARING` |
| `ledger_entries` | `group_id` (une opération = un groupe), `account_id`, `direction`, `amount`, `currency`, `order_id`, `memo`, `created_at` |

Écritures générées par les services :
- **Vente (paiement confirmé)** : Dr `1010_MOMO_CASH` (total) / Cr `4010_EXCHANGE_FEES` (frais) / Cr `2010_CUSTOMER_PAYABLE` (total − frais) / Cr `2015` si surpaiement.
- **Crypto envoyée** : Dr `2010_CUSTOMER_PAYABLE` / Cr `1100_CRYPTO_INVENTORY` (settlement = total − frais, 2 décimales).
- Tout groupe non équilibré est **rejeté par la base** (contrainte différée).

## 11. Sécurité au niveau base

- **RLS activée sur les 32 tables** (0004) : clients = propres lignes (policies `*_own`), catalogue en lecture publique, écritures admin via `service_role` uniquement.
- Buckets privés : `payment-proofs`, `kyc-documents` — lecture par policy dossier (chemin contenant l'`auth.uid()`), jamais d'URL publique.
- `service_role` : seul rôle granté sur `app_set_order_status`.
- Aucune clé privée blockchain n'existe dans la base ni dans le code.

## 12. Réplication vers le futur (non construit dans le MVP)

- `crypto_transfers.blockchain_transactions` est déjà le point d'ancrage pour un worker
  de suivi de confirmations (webhook explorateur / polling).
- `payment_verifications` sépare déjà le niveau documentaire du niveau financier —
  un moteur de vision/OCR pourra l'alimenter sans changer le schéma.
- `platform_settings` + `fees` + `exchange_rates` portent tous les paramètres que
  l'automatisation tarifaire devra lire.

---

## 13. Migration 0006 — flux VENTE (SELL) et dépôts crypto

> Fichier : `supabase/migrations/0006_sell_flow.sql`. N'ajoute **aucun** statut
> ni transition : le cycle SELL réutilise les 13 statuts et les 29 transitions
> existants avec la sémantique documentée dans `architecture.md` §11.2.

### 13.1 Colonnes ajoutées à `exchange_orders`

| Colonne | Type | Rôle |
|---|---|---|
| `payout_momo_number` | `text` | Numéro Mobile Money **du client** à créditer (SELL) |
| `payout_momo_operator` | `text` | Opérateur de réception (MTN, AIRTEL, MPESA…) |
| `deposit_txid` | `text` | TXID du dépôt client déclaré/vérifié (SELL), 8–128 |
| `deposit_txid_norm` | `text` (généré) | `lower(btrim(txid))` — **unique partiel** : un TXID ne vaut que pour une commande |
| `deposit_amount` | `numeric(36,18)` | Montant crypto réellement reçu (saisie admin à la validation) |
| `rate_expires_at` | `timestamptz` | Fin de garantie du quote SELL |

Contraintes : `deposit_txid` entre 8 et 128 caractères ; index unique partiel
`uq_orders_deposit_txid` sur `deposit_txid_norm WHERE deposit_txid_norm IS NOT NULL`.

### 13.2 Table `deposit_addresses`

Adresse de dépôt **de la plateforme** par réseau (saisie par l'admin, jamais
générée côté code — aucune clé privée) :

```
id uuid pk · network_id uuid unique → blockchain_networks · address text (26-200)
label text · is_active bool · created_at · updated_at
```

RLS : lecture publique (actives), écriture service_role. Une seule adresse
active par réseau (unique partiel sur `network_id WHERE is_active`).

### 13.3 Table `fiat_payouts` (crédit Mobile Money)

```
id uuid pk · order_id uuid unique → exchange_orders (un payout par commande)
amount_fiat numeric(18,2) > 0 · currency char(3)
momo_number text · momo_operator text · momo_reference text (réf. opérateur, ≥3)
status transfer_status (PENDING|BROADCAST|CONFIRMED|FAILED) — réutilise l'enum
sent_by uuid → admin_users · sent_at · confirmed_at · failure_reason
created_at · updated_at
```

- 1 payout **confirmé** par commande (unique) ; une référence opérateur est
  obligatoire à l'enregistrement (preuve de l'envoi effectif, jamais simulé).
- RLS : service_role ; lecture admin (`transfers.read`).

### 13.4 Écritures ledger SELL (nouvelles fonctions de service)

| Moment | Dr | Cr |
|---|---|---|
| Crypto reçue (validation SELL) | `1100_CRYPTO_INVENTORY` (brut) | `4010_EXCHANGE_FEES` (frais) + `2010_CUSTOMER_PAYABLE` (brut − frais) |
| MoMo envoyé | `2010_CUSTOMER_PAYABLE` (brut − frais) | `1010_MOMO_CASH` (brut − frais) |

Le calcul SELL : `payoutFiat = crypto × taux − frais` (symétrique du BUY où
`total = brut + frais`). Fonctions : `computeSellQuote` (pricing) +
`recordCryptoReceivedSell` / `recordMoMoPayout` (ledger).

---

## 14. v3 — Migration0007 : notifications sortantes + PawaPay

### `device_tokens` (push)
| Colonne | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid → `users` CASCADE | |
| `token` | text UNIQUE NOT NULL | jeton FCM (1 appareil =1 jeton) |
| `platform` | text CHECK (`ANDROID`,`IOS`,`WEB`) | |
| `enabled` | bool default true | faux si FCM répond `UNREGISTERED` |
| `last_seen_at` | timestamptz | rafraîchi à chaque enregistrement |
| `created_at`/`updated_at` | timestamptz | trigger `set_updated_at` |

RLS : lecture = propriétaire (`user_id = auth.uid()`), écriture service_role.

### `notification_deliveries` (tentatives WHATSAPP/PUSH)
| Colonne | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid → `users` CASCADE | |
| `channel` | text CHECK (`WHATSAPP`,`PUSH`) | |
| `type` | text | type d'événement (12 existants) |
| `title`,`body` | text | copie du message envoyé |
| `data` | jsonb default `{}` | |
| `status` | text CHECK (`PENDING`,`SENT`,`FAILED`,`SKIPPED`) default `PENDING` | |
| `provider_message_id` | text | id Meta / message id FCM |
| `error` | text | raison d'échec (aucun secret dedans) |
| `attempts` | int default 0 | |
| `created_at`/`updated_at` | timestamptz | |

Index : `(user_id, created_at desc)`, `(status)` où status = PENDING.

### `pawapay_deposits` (ACHAT via PawaPay)
| Colonne | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `order_id` | uuid → `exchange_orders` CASCADE | commande ACHAT concernée |
| `deposit_id` | uuid UNIQUE NOT NULL | **notre** UUIDv4, idempotence PawaPay (stocké avant l'appel) |
| `amount` | numeric(18,2) CHECK >0 | = `total_fiat_amount` de la commande |
| `currency` | char(3) | = `fiat_currency` |
| `phone_number` | text | MSISDN payeur |
| `provider` | text | ex. `MTN_MOMO_RWA`, `AIRTEL_RWA` (nullable = routage par PawaPay) |
| `status` | text CHECK (`INITIATED`,`ACCEPTED`,`SUBMITTED`,`COMPLETED`,`FAILED`,`REJECTED`,`NOT_FOUND`) | dernier état connu |
| `failure_reason` | jsonb | `failureReason` PawaPay |
| `provider_transaction_id` | text | réf MMO affichée au client — base du claim |
| `requested_at`,`completed_at` | timestamptz | |
| `last_payload` | jsonb | dernier callback/statut brut (audit) |
| `created_at`/`updated_at` | timestamptz | |

Index : `order_id`, `deposit_id` UNIQUE, `(status)` pour la file de rapprochement.
Un ordre peut avoir plusieurs tentatives (nouveau `deposit_id` après FAILED) ;
seule la dernière non- finale compte.

### Clés `platform_settings` ajoutées
`pawapay_enabled`, `whatsapp_enabled`, `push_enabled` (booléens, défaut absent =
désactivé). Lecture via `getSettings()`.

### Relations existantes réutilisées
- `PAYMENT_PENDING → PAYMENT_SUBMITTED` : transition déjà en base (commentaire
  obligatoire non requis) — le webhook l'émet via `app_set_order_status`.
- Confirm admin → `payment_claims` (`reference_norm` = `providerTransactionId`,
  unique) + `payment_verifications` FINANCIAL + ledger `ORDER_SALE` : **aucun
  changement**, le dossier PawaPay alimente juste les champs déjà prévus.

## 15. v3 — Synchronisation temps réel des marchés (pas de nouvelle table)

Aucune migration : la synchronisation écrit dans **`exchange_rates`**
(schéma § historique, inchangé). Éléments de contrat :

- `exchange_rates.source` : `'BINANCE'` pour les taux synchronisés depuis le
  marché, `'MANUAL'` pour les saisies admin (déjà le cas), seed = démo.
- Écriture : clôture (`effective_to = now`) + insertion, jamais d'update d'un
  taux déjà clôturé (figé sur les commandes en cours). Un taux ouvert
  `MANUAL` n'est jamais écrasé par le cron ; `POST /api/cron/sync-rates`
  (admin) force la reprise marché (`force`).
- Lecture : `getMarkets()` (taux actif + base 24 h) inchangée ;
  `GET /api/catalog` ajoute `syncedAt` (max `effective_from` des taux actifs)
  et `sources` (distinct des `source` actifs) pour l'indicateur « Live ».
- Cadence : cron Vercel `*/2` (`CRON_SECRET`) + intervalle serveur 2 min +
  bouton admin (détail architecture §13).
