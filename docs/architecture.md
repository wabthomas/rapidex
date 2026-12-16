# MG-Exchange — Architecture technique

> Document de référence — Phase 1 (Architecture, base de données, authentification).
> Version 1.0 — 2026-12-15

---

## 1. Vision

MG-Exchange est une plateforme professionnelle de change **cryptomonnaies ↔ Mobile Money**, opérée en mode **semi-manuel** au départ :

1. Le client soumet une demande d'achat de crypto et paie par Mobile Money ;
2. Il dépose la preuve de paiement (capture d'écran) ;
3. Une équipe administrative vérifie **effectivement** la réception des fonds (contrôle documentaire **et** financier) ;
4. Un opérateur exécute le transfert blockchain et enregistre le TXID ;
5. La plateforme suit les confirmations jusqu'à la clôture automatique de la commande.

> **Règle non négociable :** une capture d'écran n'est jamais une confirmation de paiement. Aucun transfert crypto n'est émis sans validation financière préalable tracée.

---

## 2. Stack technique

| Couche | Technologie | Justification |
|---|---|---|
| Frontend + API | **Next.js 16 (App Router, TypeScript)** | Application unique SSR : UI client + back-office + API REST dans un seul déploiement |
| UI | **React 19 + Tailwind CSS 4 + lucide-react** | Design system fintech, responsive mobile-first |
| Base de données | **PostgreSQL 17 (Supabase)** | RLS, migrations SQL, intégrité transactionnelle |
| Authentification | **Supabase Auth** (email/mot de passe) | Inscription, connexion, réinitialisation, sessions sécurisées |
| Stockage justificatifs | **Supabase Storage — bucket privé** | Preuves de paiement non publiques, URLs signées à durée courte |
| Validation | **Zod** | Validation serveur unique et typée (schémas partagés) |
| Tests | **Vitest** | Machine à états, calculs financiers, TOTP, wallets |
| Cache / tâches asynchrones | **Redis + workers** *(phase ultérieure)* | Architecture prévue (voir §8) — non requis pour le MVP semi-manuel |

**Clés :** la clé `service_role` Supabase n'existe que côté serveur (variables d'environnement). Le navigateur ne reçoit que la clé `anon` + RLS. Aucune clé privée blockchain n'est stockée dans le code.

---

## 3. Vue d'ensemble des modules

```
                        ┌─────────────────────────────────────────────┐
                        │            Next.js (App Router)            │
                        │                                             │
   Navigateur ────────► │  ┌──────────────┐      ┌─────────────────┐  │
   (client + admin)     │  │ UI Client    │      │ Back-office     │  │
                        │  │ (mobile-nav) │      │ (sidebar)       │  │
                        │  └──────┬───────┘      └────────┬────────┘  │
                        │         │   Server Actions /    │           │
                        │         │   Route Handlers (REST)│          │
                        │  ┌──────▼──────────────────────▼────────┐  │
                        │  │          Couche services             │  │
                        │  │  Auth · Orders · Payments ·           │  │
                        │  │  PaymentVerification · Transfers ·    │  │
                        │  │  Rates · Fees · Notifications ·       │  │
                        │  │  Disputes · Refunds · Accounting ·    │  │
                        │  │  AuditLogs · Administration           │  │
                        │  └──────┬───────────────────────┬────────┘  │
                        └─────────┼───────────────────────┼───────────┘
                                  │                       │
                    ┌─────────────▼──────────┐  ┌─────────▼──────────────┐
                    │ PostgreSQL (Supabase)  │  │ Supabase Storage       │
                    │ · RLS + triggers       │  │ · bucket payment-proofs│
                    │ · machine à états      │  │   (privé)              │
                    │ · ledger double entrée │  └────────────────────────┘
                    │ · audit_logs           │
                    └────────────┬───────────┘
                                 │
                    ┌────────────▼───────────┐
                    │ Supabase Auth          │
                    │ (sessions, reset mdp)  │
                    └────────────────────────┘
```

### Répertoire du code (modules indépendants)

```
src/
├── app/                     # Pages & route handlers (REST /api/...)
│   ├── (public)/            # Accueil, tarifs, assistance
│   ├── (auth)/              # Inscription, connexion, reset mot de passe
│   ├── (app)/               # Espace client (dashboard, acheter, commandes…)
│   └── admin/               # Back-office (vérification, exécution, paramètres)
├── lib/
│   ├── supabase/            # Clients browser/server/admin (service role)
│   ├── domain/              # Logique pure : statuts, transitions, prix, wallets, réf.
│   ├── services/            # Orchestration DB (orders, payments, verification…)
│   └── validation/          # Schémas Zod partagés frontend/API
├── components/              # Composants UI (design system)
└── tests/                   # Tests unitaires & fonctionnels
supabase/migrations/         # Migrations SQL versionnées
docs/                        # Architecture, schéma, maquettes, API, déploiement
```

---

## 4. Flux principal (cycle de vie d'une commande)

```
 Étape 1        Étape 2         Étape 3            Étape 4
 Auth ──────► Création ──────► Instructions ──────► Dépôt de
            commande         de paiement           preuve
                                                       │
                                                       ▼
      Étape 8 ◄── Étape 7 ◄── Étape 6 ◄── Étape 5  Vérification
      Confirmation  Envoi      Validation    admin      admin
      finale       crypto      paiement    (doc+fin)  (file d'attente)
        │            │            ▲                      │
        ▼            │            └──────────────────────┘
     COMPLETED       │         (fonds effectivement reçus)
  (confirmations     │
   blockchain OK)    └─ TXID enregistré → suivi confirmations
```

Chaque transition de statut est **historisée** (`order_status_histories`) : ancien statut, nouveau statut, acteur, rôle, horodatage, commentaire.

---

## 5. Machine à états des commandes

Statuts : `DRAFT · PAYMENT_PENDING · PAYMENT_SUBMITTED · PAYMENT_UNDER_REVIEW ·
PAYMENT_RECEIVED · CRYPTO_PROCESSING · CRYPTO_BROADCAST · BLOCKCHAIN_CONFIRMING ·
COMPLETED · REJECTED · DISPUTED · REFUND_PENDING · REFUNDED`

```
DRAFT ──────────────► PAYMENT_PENDING ──────► PAYMENT_SUBMITTED ──────► PAYMENT_UNDER_REVIEW
 │ (confirmation)          │ (dépôt preuve)         │ (ouverture dossier)      │
 │                         │                         │                          │
 │                         │                    [complement demandé] ◄──────────┤
 │                         │                         │                          │
 │                         │                    [rejet justifié] ──────► REJECTED
 │                         │                         │                          │
 │                         │                         ├─[fonds reçus]──► PAYMENT_RECEIVED
 │                         │                         │                          │
 │                         │                         │                   [litige]► DISPUTED
 │                         │                         │                          │
 │                    [expiration]                    │            ┌─[retry]─────┤
 │                         ▼                         │            │             │
 │                      REJECTED ◄───────────────────┘            │      REFUND_PENDING
 │                         │                                      │             │
 │                         └─[contestation]──► DISPUTED ───────────┘             │
 │                                                                               ▼
 │ PAYMENT_RECEIVED ─► CRYPTO_PROCESSING ─► CRYPTO_BROADCAST ─► BLOCKCHAIN_CONFIRMING ─► COMPLETED
 │                          ▲                    │                  │
 │                          │                    └─[échec tx]───────┤
 │                          └───────────────────────────────────────┘
 └──────────────────────────[annulation]──────────────────────► REJECTED
                                                          REFUNDED ◄─┘
```

**Table de transitions autorisées stockée en base** (`order_status_transitions`) : chaque transition exige une permission (`permission_code`) et éventuellement un commentaire obligatoire. La couche service applique la transition par **UPDATE atomique conditionné** (`WHERE status = ancien_statut`) — protection contre les doubles validations concurrentes.

Transitions critiques et leurs gardiens :

| Transition | Permission | Garde-fou |
|---|---|---|
| `PAYMENT_UNDER_REVIEW → PAYMENT_RECEIVED` | `payments.confirm` | Justification + contrôle de non-réutilisation de la référence (index unique) + enregistrement du montant réel reçu |
| `PAYMENT_RECEIVED → CRYPTO_PROCESSING` | `transfers.execute` | Paiement confirmé obligatoire (Aucune commande sans validation financière) |
| `CRYPTO_BROADCAST → BLOCKCHAIN_CONFIRMING` | `transfers.execute` | TXID unique (index partiel unique) |
| `* → REJECTED` / `* → REFUND_PENDING` | `payments.decide` / `refunds.approve` | Commentaire obligatoire (contrainte NOT NULL) |

---

## 6. Sécurité

| Exigence | Implémentation |
|---|---|
| Authentification sécurisée | Supabase Auth (Argon2 côté Supabase), cookies `httpOnly` via `@supabase/ssr`, rotation de refresh token |
| Protection brute-force | Rate-limit applicatif table `login_attempts` (5 échecs / 15 min / identifiant) + protections Supabase Auth |
| 2FA administrateurs | TOTP (RFC 6238) stockage chiffré, obligatoire pour les actions sensibles. Après une première vérification, une session 2FA signée (cookie HttpOnly, 30 min glissantes) évite de ressaisir le code à chaque étape |
| RBAC | `roles` → `role_permissions` → `permissions` ; vérifié côté serveur sur chaque route admin |
| Validation fichiers | Types mimes autorisés (JPG/PNG/WEBP), signature binaire vérifiée, taille max 5 Mo, nom randomisé |
| Stockage privé | Bucket `payment-proofs` en privé, lecture par **URL signée** (durée courte) réservée au propriétaire/admin |
| CSRF | Cookies SameSite=Lax + vérification `Origin` sur les mutations + tokens de progression de session |
| XSS | React (échappement), `Content-Security-Policy`, aucune injection `dangerouslySetInnerHTML` |
| SQL injection | Requêtes préparées (PostgREST / supabase-js) — aucun SQL concaténé |
| Double validation | UPDATE conditionnel sur statut + contraintes uniques (TXID, référence de paiement réclamée, hash de preuve) |
| Référence de paiement réutilisée | Table `payment_claims` : index unique sur référence normalisée à la confirmation |
| Capture réutilisée | `sha256` unique sur `payment_proofs` → détection d'image déjà utilisée |
| TXID vérifié | Unicité du TXID + contrôles de cohérence réseau/destinataire/montant à l'enregistrement |
| Journalisation | `audit_logs` immuables sur toutes les actions sensibles (actor, action, entité, IP, payload) |
| Secrets | Variables d'environnement uniquement, `.env*` ignoré par git, clé service jamais côté client |
| Sauvegardes | Supabase : PITR (journaux WAL) — voir `docs/deployment.md` |

**Séparation des responsabilités :**

| Rôle | Permissions typiques |
|---|---|
| `admin` (vérificateur) | `payments.review`, `payments.confirm`, `payments.decide`, `orders.read` |
| `operator` (exécution crypto) | `transfers.execute`, `transfers.record`, `orders.read` |
| `supervisor` (contrôle) | `refunds.approve`, `settings.manage`, `audit.read`, `reports.export` + double validation des opérations sensibles |

---

## 7. Intégrité financière

- **Monnaies :** crypto en `NUMERIC(36,18)`, fiat en `NUMERIC(18,2)` — jamais de `FLOAT`.
- **Journal en partie double :** `ledger_transactions` + `ledger_entries` (débit/crédit), contrainte déclenchée garantissant `SUM(débit) = SUM(crédit)` par écriture. Chaque commande génère ses écritures : commission, holdings crypto, holdings fiat, frais réseau.
- **Réconciliation :** vues SQL (`v_ledger_balance`, `v_order_financial_state`) + page rapports admin.
- **Taux et frais** versionnés (`exchange_rates.effective_from/to`, `fees`) : la commande fige un **snapshot** du taux et des frais à la création — aucune revalorisation rétroactive.
- **Aucune modification silencieuse après validation financière** : les champs sensibles de la commande sont verrouillés (trigger `prevent_post_validation_mutation`).

---

## 8. Évolutions prévues (architecture anticipée, hors MVP)

| Évolution | Préparation actuelle |
|---|---|
| Redis + workers (notifications, suivi blockchain) | Services découplés, tables `blockchain_transactions` conçues pour un worker de polling |
| Intégration opérateurs Mobile Money (API) | Couche `payment_methods` / `payment_accounts` abstraite : un adaptateur par opérateur branchable |
| Vérification blockchain automatique | Table `blockchain_transactions` (block, confirmations, last_checked_at) + job périodique |
| Vente crypto → Mobile Money | Colonnes `side` (BUY/SELL) déjà présentes sur `exchange_orders` |
| P2P escrow, wallet, API entreprises, mobile app | Modules séparés, API REST documentée (`docs/api.md`), entités ID uuid |
| Multi-devises / multi-langues | `currency` sur chaque entité financière, `user_profiles.preferred_language` |

---

## 9. Environnements

| Environnement | Usage | Données |
|---|---|---|
| `development` | Locale (`npm run dev`) | Fictives, marquées `demo` |
| `staging` | Supabase projet `mg-exchange` | Fictives clairement identifiées |
| `production` | Déploiement futur | Réelles — **jamais de simulation de paiement ou de tx crypto réussie** |

---

## 10. Livrables de la documentation

| Fichier | Contenu |
|---|---|
| `docs/architecture.md` | Ce document |
| `docs/database-schema.md` | Schéma complet, entités, intégrités, transitions |
| `docs/ui-mockups.md` | Maquettes UI/UX (tokens, navigation, wireframes) |
| `docs/api.md` | Contrat de l'API REST |
| `docs/deployment.md` | Guide de déploiement, sauvegardes, checklists sécurité |

---

## 11. v2 — Thème dark « exchange » + flux VENTE (SELL)

> Ajouté le 2026-12-16 (prompt v2 validé). Ne remplace pas les sections 1-10 ;
> les règles de sécurité et la machine à états restent inchangées.

### 11.1 Refonte UI dark (Lot 1)

- **Palette** : surfaces sombres dérivées du bleu nuit (`navy-950 #050b16` fond,
  cartes `#0f172a`/slate-900, texte slate-100/300), accents cyan conservés,
  vert/orange/rouge inchangés. Tokens dans `globals.css` (`@theme` + classes
  `.card`, `.input`, `.btn-*`) — **aucune logique métier touchée**.
- **Nouveaux écrans** : `Marchés` (liste prix RWF + variation 24 h calculée sur
  l'historique `exchange_rates` réel, jamais aléatoire), `Portfolio` (valeur
  dérivée des commandes, allocation — pas de wallet custodial), Accueil enrichi
  (valeur totale + actions rapides + mini-marché + dernières commandes).
- **Navigation** : bottom nav 5 onglets (Accueil, Marchés, Acheter, Transactions,
  Profil), sidebar desktop alignée. Hors scope : Futures, Chat, Earn, Discover,
  scanner, social.

### 11.2 Flux VENTE — crypto → Mobile Money (Lot 2)

Le client vend de la crypto : il l'envoie sur **notre adresse de dépôt** (par
réseau, configurable en admin), l'admin vérifie la réception **on-chain**, puis
crédite le **MoMo du client**. La machine à états (13 statuts) est réutilisée
avec la sémantique SELL suivante (documentée, historisée comme le BUY) :

| Statut | Sens SELL |
|---|---|
| `PAYMENT_PENDING` | Instructions de dépôt : adresse + montant exact + réseau + délai |
| `PAYMENT_SUBMITTED` | Client déclare le dépôt (TXID optionnel) |
| `PAYMENT_UNDER_REVIEW` | Admin vérifie la réception on-chain (explorer) |
| `PAYMENT_RECEIVED` | **Crypto reçue** (validation financière, écriture ledger) |
| `CRYPTO_PROCESSING` | Préparation du crédit Mobile Money |
| `CRYPTO_BROADCAST` | MoMo envoyé (référence opérateur enregistrée) |
| `BLOCKCHAIN_CONFIRMING` | Confirmation du crédit côté opérateur |
| `COMPLETED` | Client crédité — terminé |
| `REJECTED / DISPUTED / REFUND_PENDING / REFUNDED` | Annulation ou renvoi de la crypto au client (TXID de remboursement tracé) |

**Garanties identiques au BUY** : double validation admin (documentaire +
financière) avec justification obligatoire, aucune confirmation sans réalité
on-chain constatée, audit `audit_logs`, notifications, RBAC + 2FA.

**Côté client** : formulaire Vendre (quote SELL : prix d'achat = taux − frais,
taux garanti `rate_expires_at`), confirmation d'adresse de dépôt, instructions,
« J'ai effectué le dépôt » (TXID optionnel), suivi 4 étapes.

**Côté admin** : file « Ventes à créditer » → dossier (contrôle explorer +
saisie du montant crypto reçu + TXID) → formulaire payout MoMo (opérateur,
numéro client pré-rempli, montant = brut − frais, référence, date) →
confirmation du crédit → `COMPLETED`.

### 11.3 Écritures comptables SELL (partie double, équilibrée par contrainte SQL)

1. **Crypto reçue** (`PAYMENT_UNDER_REVIEW → PAYMENT_RECEIVED`) :
   Dr `1100_CRYPTO_INVENTORY` (brut) / Cr `4010_EXCHANGE_FEES` (frais) /
   Cr `2010_CUSTOMER_PAYABLE` (brut − frais — dette envers le client).
2. **MoMo envoyé** (`CRYPTO_PROCESSING → CRYPTO_BROADCAST`) :
   Dr `2010_CUSTOMER_PAYABLE` (brut − frais) / Cr `1010_MOMO_CASH` (brut − frais).
3. **Remboursement crypto** (voie REFUNDED) : inversion complète de l'écriture 1
   via `4900_REFUND_CLEARING` si nécessaire — aucun revenu conservé.

### 11.4 Garde-fous spécifiques SELL

- `exchange_orders.deposit_txid_norm` **unique** (partiel) : un TXID de dépôt
  ne peut servir qu'à une seule commande.
- `deposit_addresses` : une adresse de dépôt active par réseau, saisie/validée
  par l'admin (jamais générée par le code — aucune clé privée).
- `fiat_payouts` : 1 payout actif par commande (index partiel unique), référence
  opérateur obligatoire, montant = brut − frais contrôlé.
- Quote SELL : `rate_expires_at` (garantie de taux) + bornes min/max + frais.
- Les montants crypto reçus sont saisis par l'admin (`deposit_amount
  numeric(36,18)`) et comparés au montant attendu (écart → décision
  `AMOUNT_MISMATCH`, jamais de forçage silencieux).

---

## 12. v3 — Notifications push/WhatsApp + paiement PawaPay (2026-12-15)

### 12.1 Notifications multi-canal

`notifyUser()` reste le point d'entrée unique de tous les événements (12 types
existants). Après l'insert du fil **IN_APP** (+ ligne **EMAIL** via `withEmail`),
un *dispatch sortant best-effort* tente deux canaux supplémentaires :

| Canal | Transport | Condition | Suivi |
|---|---|---|---|
| IN_APP | table `notifications` | toujours | `read_at` |
| EMAIL | table `notifications` (channel=EMAIL) | `withEmail` | `email_sent_at` (worker futur) |
| WHATSAPP | **Meta WhatsApp Cloud API** (`POST graph.facebook.com/{v_id}/messages`, type `template`) | `platform_settings.whatsapp_enabled` + `WHATSAPP_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID` + téléphone utilisateur | `notification_deliveries` |
| PUSH | **FCM HTTP v1** (`fcm.googleapis.com/v1/projects/{id}/messages:send`, OAuth2 RS256 signé `node:crypto`) | `platform_settings.push_enabled` + `FCM_PROJECT_ID`/`FCM_CLIENT_EMAIL`/`FCM_PRIVATE_KEY` + `device_tokens` actifs | `notification_deliveries` |

Règles :
- **Le flux métier ne bloque jamais** sur un canal externe : chaque envoi est
  `try/catch` avec timeout5 s ; une erreur devient une ligne `notification_deliveries`
  status=FAILED (jamais une exception propagée).
- **Templates WhatsApp** : messages de type *template* approuvés côté Meta,
  noms configurables par événement (`payment.submitted`, `payment.confirmed`,
  `payment.rejected`, `crypto.sent`, `order.completed`, `refund.completed`).
  Sans template mappé → status=SKIPPED. Les12 types restent tous en IN_APP.
- **Push** : les APK (Android/iOS) s'enregistrent via
  `POST /api/me/device-tokens` (token FCM, plateforme) — un token = un appareil,
  upsert par token. Réponse FCM `UNREGISTERED` → token désactivé (`enabled=false`).
  Aucune clé privée côté navigateur : l'APK obtient le token via le SDK Firebase
  du bundle, le serveur seul détient `FCM_PRIVATE_KEY`.
- `notification_deliveries` : tentatives par canal (`WHATSAPP`/`PUSH`),
  status `PENDING → SENT | FAILED | SKIPPED`, `provider_message_id`, `error`,
  `attempts` — visible dans le back-office (observabilité, pas une file cron
  dans le MVP : envoi synchrone best-effort à l'événement).

### 12.2 Paiement Mobile Money via PawaPay (ACHAT)

PawaPay est un **canal de paiement optionnel** en plus du dépôt manuel avec
preuve (ce dernier reste disponible). Il ne concerne que les commandes **ACHAT**.

**Séquence** (documents : PawaPay Merchant API v2) :

1. Commande `PAYMENT_PENDING` → le client choisit « PawaPay », saisit son
   numéro (MSISDN) + opérateur → `POST /api/orders/[reference]/pawapay`.
2. Le serveur **génère et persiste d'abord** un `deposit_id` UUIDv4 (règle
   PawaPay : stocker avant l'appel, idempotence par `depositId`), ligne
   `pawapay_deposits` status=INITIATED.
3. Appel `POST {base}/v2/deposits` :
   ```json
   { "depositId": "<uuid>", "amount": "68766.25", "currency": "RWF",
     "payer": { "type": "MMO", "accountDetails": { "phoneNumber": "+2507…",
                "provider": "MTN_MOMO_RWA" } },
     "customerMessage": "MGX-XXXXXXXXXXXX", "metadata": [{ "orderId": "…" }] }
   ```
   Réponse d'initiation : `ACCEPTED` (traitement lancé — le client valide le
   PUSH sur son téléphone) · `REJECTED` (motif stocké, nouvelle tentative
   possible avec un nouveau `depositId`) · `DUPLICATE_IGNORED`.
4. **Source de vérité** : `GET {base}/v2/deposits/{depositId}` →
   `{status: FOUND|NOT_FOUND, data:{status: ACCEPTED|SUBMITTED|COMPLETED|FAILED}}`.
   Le client poll `GET /api/orders/[reference]/pawapay?refresh=1`.
5. **Callback** (configuré dans le dashboard PawaPay) :
   `POST /api/webhooks/pawapay` → réponse **200 immédiate**, traitement
   asynchrone. Le handler **re-vérifie systématiquement** via l'API
   (re-check) ; si l'API est injoignable, il n'accepte le payload que pour un
   `depositId` **que nous avons créé**, au montant/devise exacts de la commande.
6. `COMPLETED` (montant et devise conformes) → transition
   `PAYMENT_PENDING → PAYMENT_SUBMITTED` (transition existante), commentaire
   « Paiement PawaPay confirmé — réf {providerTransactionId} », audit
   `pawapay.completed`, notification client. **Aucun `PAYMENT_RECEIVED` automatique.**
7. L'admin voit le panneau PawaPay dans le dossier (montant, MSISDN, opérateur,
   `providerTransactionId`) et exécute la **validation financière habituelle**
   (justification ≥5 car., ledger `ORDER_SALE` au confirm) → crypto envoyée.

**Garde-fous (inchangés du MVP)** :
- Jamais de `PAYMENT_RECEIVED` sans validation admin — le webhook ne fait que
  déposer le dossier en attente (règle « pas de simulation, pas d'envoi sans
  validation » respectée : les fonds sont confirmés par le provider **et** par l'admin).
- `providerTransactionId` (ou `depositId`) sert de référence de claim
  (`payment_claims.reference_norm` unique) → anti-réutilisation inter-ordres.
- Montant attendu = `total_fiat_amount` ; tout écart → status=FAILED + audit.
- Idempotence webhook : un callback déjà traité est un no-op (ligne finale).
- Secrets uniquement en variables d'environnement ; URL de base selon le
  environnement : `https://api.sandbox.pawapay.io` (sandbox) /
  `https://api.pawapay.io` (production). Whitelist IP callbacks côté PawaPay
  (doc PawaPay) ; signed-callbacks (RFC-9421) = durcissement optionnel, le
  re-check serveur fait foi.
- Mode démo : `metadata.demo` conservé ; aucun appel réseau réel sans
  `pawapay_enabled` + jeton présent (sinon message clair « PawaPay non configuré »).

**Variables d'environnement v3** (jamais en base, jamais côté client) :

| Variable | Usage |
|---|---|
| `PAWAPAY_API_BASE` | `https://api.sandbox.pawapay.io` ou `https://api.pawapay.io` |
| `PAWAPAY_API_TOKEN` | jeton Merchant API (dashboard PawaPay) |
| `WHATSAPP_TOKEN` | jeton Meta Graph (system user token) |
| `WHATSAPP_PHONE_NUMBER_ID` | numéro business expéditeur |
| `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` | compte de service Firebase (HTTP v1) |

Activation runtime : `platform_settings` → `pawapay_enabled`,
`whatsapp_enabled`, `push_enabled` (booléens, onglet « Canaux » des réglages
admin) — les trois exigent aussi leurs variables d'environnement.

## 13. v3 — Synchronisation temps réel des marchés (2026-12-15)

L'écran **Marchés** (et l'accueil) affichent les taux de `exchange_rates`.
Objectif : ces taux suivent le marché en quasi temps réel, sans clé API et
sans simuler de données.

### Sources (cléless, gratuites)

| Donnée | Source | Endpoint |
|---|---|---|
| Prix crypto → USDT | **Binance REST public** | `GET /api/v3/ticker/24hr?symbols=[…]` |
| Taux USD → RWF | **open.er-api.com** | `GET /v6/latest/USD` → `rates.RWF` |

Taux calculé : `rate_RWF = prix_USDT × taux_USDT_RWF` (décimal exact via
`mulDec` de `src/lib/domain/money.ts`, jamais de float pour le stockage).
Paires : `BTCUSDT`, `ETHUSDT`, `SOLUSDT`, `TRXUSDT`, `USDCUSDT` ;
`USDT` = taux RWF directement (stable). Si l'API FX échoue, la
synchronisation est **annulée** (on ne recalcule jamais un taux RWF sans
devise fiable) — les derniers taux restent en place.

### Cadence et déclencheurs (3 niveaux)

1. **Cron Vercel** — `vercel.json` → `GET /api/cron/sync-rates` (quotidien en
   Hobby, `*/2 * * * *` sur le plan Pro), authentifié par `Authorization: Bearer ${CRON_SECRET}`.
2. **Planificateur serveur** — sur un process Node long-lived (dev,
   self-hosted), le module `market-sync` enregistre un `setInterval` (2 min,
   via `globalThis` pour survivre au HMR) dès la première lecture de
   `/api/catalog`. Désactivé automatiquement sur Vercel (serverless) où le
   cron fait foi (`process.env.VERCEL`).
3. **Manuel** — bouton « Synchroniser maintenant » (onglet Taux des réglages
   admin, permission `settings.manage`) → `POST /api/cron/sync-rates`.

### Règles d'insertion (anti-bruit, historique propre)

- Nouvelle ligne `exchange_rates` seulement si `|Δ| ≥ 0,05 %` depuis le dernier
  taux **ou** si le dernier a plus de **5 min** (l'historique sert au calcul de
  la variation 24 h — un point récent est toujours nécessaire).
- Clôture de l'ancienne ligne (`effective_to = now`) puis insertion du
  nouveau, `source = 'BINANCE'` (les saisies manuelles restent `MANUAL`).
- **Précédence manuelle** : si le taux ouvert d'une crypto est `MANUAL`, le
  cron et le planificateur le **respectent** (aucune écriture). Seul le bouton
  admin « Synchroniser maintenant » force la reprise (`force: true`).
- Aucune ligne insérée si le fetch provider échoue (timeout 8 s, best-effort) :
  jamais de taux inventé.

### Lecture côté client

- `GET /api/catalog` expose en plus `syncedAt` (max `effective_from` des taux
  actifs) et `sources` (origines des taux actifs).
- L'écran Marchés rafraîchit les données **toutes les 20 s** et affiche un
  badge « ● Live » avec l'heure de dernière synchro ; bouton manuel de
  rafraîchissement. En cas d'échec serveur, les derniers taux connus restent
  affichés avec leur horodatage (jamais de données fabriquées).

### Échecs et limites

- Sandbox sans egress provider : la synchro échoue proprement (état
  « derniers taux connus »), les tests couvrent le calcul via fetch simulé.
- Rate-limit Binance : endpoint `24hr` poids faible, cadence 2 min largement
  dans les limites. open.er-api : 1 req/min gratuite → cadence 2 min.
- Le cron Vercel minuté nécessite le plan Pro ; en Hobby, le planificateur
  serveur + le bouton admin couvrent les déploiements Node long-lived.

## 14. v4 — Connexion Google + WhatsApp (2026-12-15)

Deux canaux additionnels à l'email/mot de passe, gérés par **Supabase Auth**
(aucun secret dans le dépôt, aucun code OAuth implémenté à la main).

### Google (OAuth2 + PKCE)

```
Bouton → GET /api/auth/oauth/google
       → supabase.auth.signInWithOAuth({ provider: "google",
             redirectTo: APP_URL + "/auth/callback" })
       →302 vers accounts.google.com (state + PKCE stockés en cookies)
       → GET /auth/callback?code=… → exchangeCodeForSession → cookies de session
       → audit auth.login (method=google) → /dashboard (ou /admin si rôle admin)
```

- **Configuration requise (une fois, hors dépôt)** :
  1. Google Cloud Console → OAuth client → redirect URI
     `https://<ref>.supabase.co/auth/v1/callback` ;
  2. Supabase Dashboard → Authentication → Providers → Google →
     coller Client ID/Secret → Enable.
  Les credentials vivent dans Supabase, jamais dans le code ni la base.
- `uri_allow_list` Supabase doit contenir l'URL de production (déjà
  localhost + preview).
- Repli : si le fournisseur n'est pas configuré, Supabase renvoie
  `provider not enabled` → message FR explicite sur le formulaire.

### WhatsApp (OTP téléphonique)

```
Étape1 : POST /api/auth/whatsapp/send    { phone }
         → normalisation E.164 (07… → +2507…)
         → rate-limit applicatif (5 échecs / 15 min / numéro)
         → supabase.auth.signInWithOtp({ phone, options: { channel: "whatsapp" } })
Étape2 : POST /api/auth/whatsapp/verify  { phone, token }
         → verifyOtp({ type: "sms" }) → session cookies → audit → /dashboard
```

- Supabase envoie le code **via le fournisseur SMS configuré** (Twilio) sur le
  canal WhatsApp : un expéditeur WhatsApp activé côté Twilio est requis.
- `external_phone_enabled = true` (activé via `update_auth_config`), provider
  Twilio (`sms_provider=twilio`) à renseigner dans le dashboard Supabase
  (Account SID, Auth Token, Message Service SID).
- Le premier code vérifié crée le compte s'il n'existe pas (inscription en
  une étape), conformément au flux phone OTP de Supabase.
- Rate-limit : protections Supabase (`rate_limit_sms_sent=30`,
  `sms_max_frequency=5`) **+** `login_attempts` applicatif (même fenêtre que
  l'email : 5 échecs / 15 min / numéro).

### Règles transverses

- Aucun nouveau secret côté application : Google → Supabase ; Twilio →
  Supabase. `.env.local` inchangé.
- Toutes les connexions (mot de passe, Google, WhatsApp) passent par les
  mêmes cookies de session `@supabase/ssr` → middleware, RBAC, 2FA admin et
  audit inchangés.
- Les tentatives sont auditées (`auth.login`, `auth.login_failed`,
  `auth.login_blocked`) avec la méthode utilisée.
- Echec réseau/provider → jamais de session partielle : message FR +
  réessai possible.
