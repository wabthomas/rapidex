# MG-Exchange — Crypto ↔ Mobile Money

Plateforme professionnelle d'échange **crypto ↔ Mobile Money** : achetez de la
cryptomonnaie en payant par Mobile Money (MTN MoOp, Airtel Money, M-Pesa…), avec
**vérification manuelle des paiements par un admin** avant tout envoi de crypto
(MVP semi-manuel, architecturé pour automatiser paiements/vérification/transferts).

> 🇫🇷 Cahier des charges complet : voir `docs/` — architecture, schéma de données,
> maquettes UI/UX. Le développement suit les phases 1→7 du cahier des charges.

## Stack

| Couche | Choix |
|---|---|
| Front + API | **Next.js 16** (App Router, Route Handlers REST) — TypeScript strict |
| Base + Auth + Storage | **Supabase** (Postgres 17, RLS, buckets privés, Auth sessions) |
| Styles | **Tailwind CSS 4** (tokens `@theme` : bleu nuit, cyan, vert/orange/rouge) |
| Validation | **Zod** (entrées API) + contraintes SQL (dernière ligne de défense) |
| Tests | **Vitest** (transitions de statut, opérations financières, TOTP, wallets) |
| 2FA admin | TOTP RFC 6238 maison (`node:crypto`, secret chiffré AES-256-GCM) |

## Démarrage rapide

```bash
# 1. Dépendances
npm install

# 2. Variables d'environnement
cp .env.example .env.local
#    NEXT_PUBLIC_SUPABASE_URL / ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
#    NEXT_PUBLIC_APP_URL, ENCRYPTION_KEY (32 octets base64 pour TOTP), TZ
#    — Canaux v3 (optionnels, activation dans Réglages → Canaux) :
#    PAWAPAY_API_BASE, PAWAPAY_API_TOKEN, PAWAPAY_CALLBACK_URL
#    WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TEMPLATES (JSON, optionnel)
#    FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY (PEM, \n échappés)
#    CRON_SECRET (optionnel) — authentification du cron de synchro des marchés

# 3. Base de données (migrations 0001→0007) : via le connecteur Supabase
#    ou le CLI : supabase db push   (fichiers supabase/migrations/*.sql)

# 4. Données de démonstration (optionnel, 100 % fictif)
psql < supabase/seed-demo.sql     -- ou exécuter via le connecteur

# 5. Lancer
npm run dev                       # http://localhost:3000
```

### Comptes de démonstration (seed)

| Compte | Mot de passe | Rôle |
|---|---|---|
| `admin@demo.mg-exchange.local` | `Demo!2026` | Administrateur (back-office `/admin`) — **2FA à activer au premier accès** (Réglages → 2FA) |
| `client@demo.mg-exchange.local` | `Demo!2026` | Client avec 3 commandes de démo (à payer, en vérification, terminée) + KYC en attente |

> Les données de démo sont **fictives** (TXID fictif, numéros MoMo fictifs) et
> marquées `metadata.demo`. Ne jamais simuler un paiement reçu ou un transfert
> blockchain réussi en production.

## Tests & qualité

```bash
npx vitest run      # 106 tests : transitions de statut, décimales/frais (BUY+SELL),
                    #            TOTP, adresses BTC/ETH/TRON/SOL, SHA-256,
                    #            PawaPay (corps/contrôle montant), WhatsApp (E.164,
                    #            templates), FCM (JWT RS256, corps message),
                    #            synchro marchés (calcul RWF, seuils, providers),
#            auth sociale (E.164 WhatsApp, masquage, messages d'erreur)
npx tsc --noEmit    # typage strict — 0 erreur
npm run build       # build production
```

## Architecture (résumé)

```
src/
├── middleware.ts            Sessions + gardes (/dashboard…, /admin) + cache no-store admin
├── app/
│   ├── page.tsx             Landing
│   ├── (auth)/              login · register · reset-password
│   ├── (app)/               dashboard · buy · orders/[ref] · transactions
│   │                        profile · notifications · kyc · support   (bottom-nav mobile)
│   ├── admin/               dashboard · verification · orders(+dossier) · transfers
│   │                        settings · users · audit · disputes · kyc  (RBAC + 2FA)
│   └── api/                 REST modulaire : auth(5), me, catalog, quote, orders(+5),
│                            notifications, kyc, support, admin/* (20+ routes)
├── components/ui.tsx        Logo, StatusBadge (13 statuts), Alert, Toast, StatCard…
├── lib/
│   ├── api-client.ts        Client fetch : {ok,data}|{ok,error}, en-tête x-totp
│   ├── api/                 http.ts (apiHandler, zod), admin-guard.ts (RBAC+TOTP)
│   ├── supabase/            client (anon, navigateur), server (cookies), admin (service)
│   ├── domain/              status.ts (machine à états), money.ts (décimales exactes),
│   │                        wallet.ts (validation BTC/EVM/TRON/SOL), sha256.ts (pur TS)
│   └── services/            orders, payments, verification, transfers, disputes,
│                            ledger (partie double), pricing, authz, totp, audit,
│                            notifications, users, ratelimit, errors
supabase/
├── migrations/0001…0007    Schéma + RLS + seed (35 tables, 29 transitions, 22 perms)
└── seed-demo.sql            Données de démonstration fictives (idempotent)
tests/                       Vitest — statuts, finances, TOTP, wallets
docs/                        architecture.md · database-schema.md · ui-mockups.md
```

### Garanties métier (implémentées à la base)

- **Machine à états** : seules les 29 transitions du seed sont possibles (trigger),
  chacune historisée (ancien → nouvel état, acteur, date, commentaire).
- **Validation financière obligatoire** : pas de `CRYPTO_PROCESSING` sans
  `PAYMENT_RECEIVED` ; le verrou `prevent_post_validation_mutation` interdit toute
  modification silencieuse après validation.
- **Double validation admin** : `payment_verifications` (documentaire + financier),
  8 décisions, justification obligatoire ; la capture seule n'est jamais suffisante.
- **Anti-fraude** : référence MoMo unique (`payment_claims.reference_norm`),
  empreinte SHA-256 des justificatifs, TXID unique et non réutilisable,
  adresses de portefeuille validées par réseau (checksum Base58/Bech32, longueurs).
- **Comptabilité** : partie double équilibrée **par contrainte SQL** (rejet en cas
  de déséquilibre), tout mouvement rattaché à une commande.
- **Sécurité** : RBAC (admin/operator/supervisor), 2FA TOTP obligatoire sur les
  mutations admin, rate limiting, validation d'uploads par signature binaire,
  bucket privés, audit complet, **aucune clé privée** dans le code ou le navigateur,
  références de commandes non prédictibles (`MGX-` + 12 hex).

## Déploiement

1. **Supabase** : créer le projet, appliquer `supabase/migrations/0001→0007`
   (dans l'ordre), optionnellement `seed-demo.sql` en staging.
   Config Auth : `site_url` + `uri_allow_list` = domaine de production.
2. **Variables** : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY` (serveur uniquement), `NEXT_PUBLIC_APP_URL`,
   `MGX_ENCRYPTION_KEY` (clés de chiffrement des secrets 2FA — à ne jamais perdre),
   `TZ` (défaut `Africa/Kigali`).
   **Canaux v3 (optionnels)** — secrets serveur uniquement, activation runtime dans
   Réglages → Canaux (désactivés par défaut) :
   - *PawaPay* : `PAWAPAY_API_BASE` (`https://api.pawapay.io`), `PAWAPAY_API_TOKEN`
     (dashboard PawaPay), `PAWAPAY_CALLBACK_URL` (URL publique du webhook
     `/api/webhooks/pawapay`) — whitelist IP provider pour le webhook.
   - *WhatsApp* : `WHATSAPP_TOKEN` (Meta System User), `WHATSAPP_PHONE_NUMBER_ID`,
     optionnel `WHATSAPP_TEMPLATES` (JSON de surcharge des noms de templates
     approuvés : `payment_submitted`, `payment_confirmed`, `payment_rejected`,
     `crypto_sent`, `order_completed`, `refund_completed` — paramètre `{1}` =
     référence commande).
   - *Push APK* : `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY`
     (clé PEM du compte de service Firebase, `\n` échappés).
   - *Connexion Google* (une fois, hors dépôt) : Google Cloud Console →
     OAuth client → redirect URI `https://<ref>.supabase.co/auth/v1/callback`,
     puis Supabase Dashboard → Authentication → Providers → Google →
     coller Client ID/Secret → Enable. Aucun secret dans l'application.
   - *Connexion WhatsApp* : Supabase Dashboard → Authentication → Phone →
     provider **Twilio** avec un expéditeur **WhatsApp activé** (Account SID,
     Auth Token, Message Service SID). `external_phone_enabled` est déjà
     activé sur le projet ; le premier code vérifié crée le compte si besoin.
   - *Marchés temps réel* : `CRON_SECRET` (cron Vercel quotidien sur
     `/api/cron/sync-rates` — Binance public + open.er-api.com, sans clé ;
     passer à `*/2 * * * *` sur le plan Pro pour une synchro toutes les 2 min ;
     sur un serveur Node long-lived un planificateur interne prend le relais,
     et le bouton « Synchroniser maintenant » des réglages reste disponible).
3. **Vercel** (ou tout hébergeur Node) : build `next build`, runtime Node 20+.
   Aucun worker requis pour le MVP (le suivi de confirmations est manuel/admin).
4. **Après mise en production** : désactiver `mailer_autoconfirm`, acturer la
   rotation des refresh tokens, restreindre l'allowlist d'URL, configurer SMTP
   Supabase pour les e-mails (12 événements de notification).
5. **Vérification post-déploy** : créer un compte admin, activer la 2FA, passer
   une commande réelle de bout en bout (aucune donnée de démo en production).

## Feuille de route (phases du cahier des charges)

- ✅ **Phases 1–6** : socle, auth, catalogue/prix, commandes, vérification admin,
  exécution crypto manuelle, notifications in-app, back-office complet, tests, docs.
- ✅ **v2 — VENTE crypto → Mobile Money** : devis SELL, adresses de dépôt par réseau
  (config admin), déclaration de dépôt TXID, vérification on-chain, double validation,
  crédits Mobile Money (`fiat_payouts`, réf. opérateur obligatoire), ledger dédié ;
  refonte sombre (navy/cyan) + écrans Accueil, Marchés (variation 24 h issue de
  l'historique des taux), Portfolio.
- ⏳ **Phase 7 (automatisation)** : webhooks opérateurs Mobile Money → validation
  automatique documentaire ; node/worker de suivi de confirmations blockchain ;
  envoi crypto via API d'exchange/custodian (jamais de clé privée côté serveur web) ;
  e-mails transactionnels (Supabase SMTP/Resend).
- ❌ Hors MVP (préparé côté schéma seulement) : P2P, wallet multi-soldes,
  app mobile, multi-pays, futures/marge, earn/staking.

## Licence

Usage interne — MG-Exchange. Toute décision sensible est journalisée (`audit_logs`).
