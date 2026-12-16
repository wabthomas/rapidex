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
