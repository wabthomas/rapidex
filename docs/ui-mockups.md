# MG-Exchange — Maquettes UI/UX

> Cahier des charges §UI : **bleu nuit** en primaire, **blanc** pour les surfaces/cartes,
> **turquoise/cyan** en accent, **vert** confirmations, **orange** en attente, **rouge**
> erreurs/refus. Typographie moderne lisible, **mobile-first** : bottom nav sur mobile
> (Accueil, Acheter, Transactions, Profil), sidebar sur desktop.
> Tokens implémentés dans `src/app/globals.css` (`@theme` Tailwind 4) + `src/components/ui.tsx`.

---

## 1. Système visuel

```
Palette
  bleu nuit  : #0B1F3B (navy-900) — header, sidebar, boutons primaires, titres
  surface    : #FFFFFF — cartes, formulaires ; fond app : #F4F7FB
  accent     : #06B6D4 (cyan-500) / #2DD4BF (turquoise-400) — liens, focus, progression
  succès     : #10B981 (vert)   en attente : #F59E00 (orange)   erreur : #EF4444 (rouge)
  neutres    : slate-50 → slate-900 pour texte et bordures

Typographie : Inter / système — titres 700-800, corps 400-500, chiffres en tabulaire
              (font-mono pour réf. de commande, TXID, montants crypto)

Composants (components/ui.tsx)
  <Logo/> <StatusBadge/> <Alert/> <Toast/> <Spinner/> <LoadingBlock/> <StatCard/>
  StatusBadge colore les 13 statuts : vert (COMPLETED), orange (en attente),
  rouge (REJECTED/FAILED), cyan (en cours), slate (DRAFT)…

Boutons : primary (navy), secondary (outline), danger (rouge), ghost.
Champs : label + input + message d'erreur inline (rouge), focus cyan.
```

## 2. Coquille applicative

### Mobile (< 768 px)
```
┌──────────────────────────────┐
│ ☰  MG-Exchange    [🔔][👤]  │  ← topbar
│                              │
│        (contenu page)        │
│                              │
├──────────────────────────────┤
│  🏠      💰      📋      👤  │  ← bottom nav fixe
│ Accueil Acheter Transactions Profil
└──────────────────────────────┘
```

### Desktop (≥ 768 px)
```
┌─────────┬──────────────────────────────────────┐
│ MG-     │  fil d'Ariane / titre + actions      │
│ Exchange│                                      │
│         │        (contenu large)               │
│ 🏠 Accueil                                    │
│ 💰 Acheter                                     │
│ 📋 Transactions                                │
│ 📄 Profil / KYC                                │
│ 🔔 Notifications                               │
│ 🎫 Support                                     │
│         │                                      │
│ [Déconnexion]                                  │
└─────────┴──────────────────────────────────────┘
```

---

## 3. Pages client

### 3.1 Landing (`/`)
```
┌─────────────────────────────────────────────────────┐
│ MG-Exchange          [Se connecter] [Créer compte]  │
├─────────────────────────────────────────────────────┤
│  Achetez de la crypto avec Mobile Money   (h1)      │
│  Taux en direct · Vérification manuelle · Sécurisé  │
│  [Commencer]                                        │
├──────────┬──────────┬──────────┬────────────────────┤
│ ✅ 1.    │ ✅ 2.    │ ✅ 3.    │ ✅ 4.              │
│ Commande │ Paiement │ On vérifie│ Crypto envoyée    │
├──────────┴──────────┴──────────┴────────────────────┤
│ Cartes taux : USDT 1 355 RWF · BTC · ETH (cyan)     │
├─────────────────────────────────────────────────────┤
│ Footer : mentions, sécurité (pas de clés privées),  │
│          statut des services                        │
└─────────────────────────────────────────────────────┘
```

### 3.2 Auth (`/login`, `/register`, `/reset-password`)
```
┌──────────────────────────────────┐
│        [Logo MG-Exchange]        │  carte centrée, fond navy dégradé
│  ┌────────────────────────────┐  │
│  │ Email                      │  │
│  │ Mot de passe      [👁]     │  │
│  │        [Se connecter]      │  │  bouton navy pleine largeur
│  │ Mot de passe oublié ?      │  │  lien cyan
│  │ Pas de compte ? S'inscrire │  │
│  └────────────────────────────┘  │
└──────────────────────────────────┘
```

### 3.3 Dashboard (`/dashboard`)
```
┌──────────────────────────────────────────────┐
│ Bonjour, Prénom            [🔔] [Nouvelle ▸] │
├───────────────┬──────────────────────────────┤
│ 📊 StatCard   │  ▸ En attente de paiement  1 │  files cliquables
│ 📈 StatCard   │  ▸ À vérifier            1  │  (orange/rouge si urgent)
│ 💰 StatCard   │  ▸ En cours crypto        0  │
├───────────────┴──────────────────────────────┤
│ Dernières commandes                          │
│ MGX-XXXX…  USDT  50  68 766 RWF  [badge] ▸  │
│ MGX-YYYY…  BTC 0,005  685 125 RWF  [badge] ▸│
└──────────────────────────────────────────────┘
```

### 3.4 Acheter (`/buy`) — 4 étapes (stepper cyan)
```
Étape 1  Montant & devise
  [Crypto ▾] [Réseau ▾]        (selects avec logos)
  Montant crypto : [ 50      ]  ⇄  ≈ 68 750 RWF
  Taux : 1 USDT = 1 355 RWF · frais 1,5 % · total 68 766 RWF
  Récap : crypto reçue exacte, frais détaillés          ← recap obligatoire
  [Continuer]

Étape 2  Adresse de réception
  Réseau : TRON (TRC-20)
  Adresse : [ 0x… ou T…                       ]
  ⚠ Validation en direct (BAD_CHECKSUM / WRONG_PREFIX…)
  ☐ Je confirme que cette adresse est correcte et sur le bon réseau
  [Créer la commande]  (désactivé tant que non confirmé)

Étape 3  Instructions de paiement  → /orders/[ref]
Étape 4  Déclaration du paiement   → /orders/[ref]
```

### 3.5 Instructions de paiement (`/orders/[ref]`, statut PAYMENT_PENDING)
```
┌──────────────────────────────────────────────┐
│ Commande MGX-1A2B3C4D5E6F   [En attente 🟠] │
│ ⏳ Payez avant 14:32 (compte à rebours)      │
├──────────────────────────────────────────────┤
│  Operator      MTN Mobile Money              │
│  Bénéficiaire  MG-Exchange SARL              │
│  Numéro        0788 000 001      [📋 copier] │
│  Montant EXACT 68 766 RWF        [📋 copier] │
│  Réf. commande MGX-1A2B3C4D5E6F [📋 copier] │
│  (compteur unique, non réutilisable)         │
├──────────────────────────────────────────────┤
│ Instructions : envoyez le montant exact…     │
└──────────────────────────────────────────────┘
```

### 3.6 Déclaration du paiement (formulaire sur la même page)
```
Numéro expéditeur*   [0788……]   Nom du titulaire* [        ]
Référence MoMo*      [JX…  ]    Date/heure*       [datetime-local]
Montant envoyé*      [68766]    Devise            RWF (fixe)
📎 Justificatif*  [Choisir fichier]  (JPG/JPEG/PNG/WEBP ≤ 5 Mo)
   ┌──────────────────┐  aperçu + ✕ retirer
   │  (screenshot)    │
   └──────────────────┘
☐ Je certifie avoir effectué ce paiement…       ← case obligatoire
[Déclarer le paiement]                          verrouille ensuite la commande
```

### 3.7 Suivi commande (`/orders/[ref]`)
```
Pipeline (4 étapes, cyan = fait, orange = courant) :
  Paiement → Vérification → Envoi crypto → Terminée

• PAYMENT_SUBMITTED / UNDER_REVIEW : « Vérification en cours — ne payez qu'une fois »
  + récap déclaration + justificatif (aperçu)
• PAYMENT_RECEIVED : « Paiement confirmé — préparez votre portefeuille »
• CRYPTO_BROADCAST : TXID cliquable + lien explorer + barre 0/3 confirmations
• COMPLETED : ✅ reçu téléchargeable (impression PDF) + TXID + montants
• REJECTED / REFUND_PENDING : motif affiché + [Ouvrir un litige] (formulaire)
• Historique complet : date, ancien→nouveau statut, acteur, commentaire
```

### 3.8 Transactions (`/transactions`)
```
[Filtres : Toutes | En attente | En cours | Terminées | Rejetées]
┌────────────────────────────────────────────────┐
│ MGX-…  12 déc. 14:02   USDT · TRON            │
│ 50 USDT → 68 766 RWF              [badge 🟠] ▸│
└────────────────────────────────────────────────┘
  pagination ‹ 1 2 3 ›
```

### 3.9 Profil / KYC / Notifications / Support
```
Profil        : infos (nom, email, pays) [Enregistrer] · Sécurité · [Déconnexion]
KYC           : état (Non requis / En attente 🟠 / Approuvé ✅ / Rejeté ❌)
                formulaire : type doc*, n°*, pays*, recto + selfie (aperçu), envoi multipart
Notifications : liste (icône canal, date, lien commande) + [Tout marquer comme lu]
Support       : FAQ accordéon + « J'ai un problème » → référence concernée,
                catégorie, description → ticket + notification admin
```

---

## 4. Pages admin (`/admin`)

### 4.1 Coquille admin
```
Desktop : sidebar navy — Dashboard, Vérifications, Commandes, Transfers,
          Utilisateurs, Réglages, Journal, Litiges, KYC (filtrée par permission)
Mobile  : topbar ☰ + menu plein écran
Badge 2FA : modal « Code à deux facteurs » (6 chiffres) → mémorisé pour la session
401 → /login · 403 → carte « Accès refusé »
```

### 4.2 Dashboard admin
```
┌─────────────────────────────────────────────────────┐
│ KPI (StatCard) : Commandes · Volume RWF · Commissions│
│ ⚠ Files urgentes (cartes cliquables, compteur orange)│
│   Paiements à vérifier · Litiges ouverts · KYC en att│
│ Dernières commandes (table compacte, badges)         │
└─────────────────────────────────────────────────────┘
```

### 4.3 Centre de vérification (`/admin/verification`)
```
Recherche [réf / expéditeur / n° MoMo]
Alert : « La capture d'écran n'est jamais une preuve suffisante »
Liste : MGX-… | montant déclaré | réf. MoMo | depuis | [Examiner ▸]
→ ouvre le dossier (page ci-dessous)
```

### 4.4 Dossier commande (`/admin/orders/[ref]`)
```
┌──────────────────────────────────────────────────────┐
│ MGX-…  [badge]   client · montants · réseau          │
├───────────────────────────┬──────────────────────────┤
│ JUSTIFICATIF              │ DÉCLARATION vs ATTENDU   │
│ [aperçu image]            │ attendu : 685 125 RWF    │
│ SHA-256 : a1b2…           │ déclaré : 685 125 RWF    │
│ [ouvrir en grand]         │ reçu   : [saisie admin]  │
│                           │ réf. MoMo vérifiée : [ ] │
├───────────────────────────┴──────────────────────────┤
│ PANEL DE DÉCISION (toute décision exige une justif.) │
│ [Confirmer] [Rejeter] [Demander info] [Anomalie]     │
│ niveau : Documentaire/Financial · décision ▾         │
│ justification* [________________] (≥ 5 car.)         │
├──────────────────────────────────────────────────────┤
│ Transfert crypto : TXID · de · vers · montant · date │
│ Suivi confirmations : ██████░░ 2/3 · explorer ↗      │
│ Historique : 14:02 PAYMENT_SUBMITTED — client        │
│              14:10 UNDER_REVIEW — admin (motif…)     │
│ Transitions autorisées (liste, permissions)          │
└──────────────────────────────────────────────────────┘
```

### 4.5 Autres écrans admin
```
Commandes   : chips de filtres par statut · recherche · pagination · [Exporter CSV]
Transfers   : « Prêts à envoyer » (PAYMENT_RECEIVED) + « En cours » (txid saisis)
Réglages    : onglets Général · Taux · Frais · Comptes MoMo (CRUD) · Réseaux · 2FA
              (secret TOTP + QR + activation)
Utilisateurs: table + [Suspendre]/[Réactiver] + rôle
Journal     : lignes expandables (payload JSON), filtre, pagination
Litiges     : [Résoudre] (résolution documentée) · Remboursements [Exécuter] (réf MoMo)
KYC         : file d'attente · ouverture dossier · [Approuver] / [Rejeter + motif]
```

---

## 5. Règles transverses

- **Aucun montant crypto sans récap** : chaque écran d'achat affiche taux, frais, total,
  crypto reçue exacte.
- **Référence unique et non prédictive** (`MGX-` + 12 hex) affichée partout avec bouton copier.
- **Une capture d'écran ne suffit jamais** : rappel visible dans la file de vérification.
- **Toute décision admin exige une justification** (champ bloquant, ≥ 5 caractères).
- **Erreurs** : alert inline (rouge) + toast ; succès : toast vert ; chargement : spinner.
- **Accessibilité** : labels associés, focus cyan visible, cibles ≥ 44 px, contrastes AA.

---

## 6. Maquettes v2 — thème dark, marchés, portfolio, vente (Lot 1 + Lot 2)

> Références : captures d'un échange crypto professionnel (dark, listes de
> marchés denses, portfolio avec actions rapides). **Remplace la palette §1** :
> le bleu nuit devient le fond, les surfaces passent en cartes sombres.

### 6.1 Tokens dark (globals.css @theme)

```
fond app      : navy-950 #050b16 → dégradé slate-950
cartes        : #0f172a (slate-900) + bord slate-800/60, ombre discrète
texte         : titres slate-50 · corps slate-300 · secondaire slate-400
accent        : cyan-500/400 (focus, liens, progression) — conservé
confirmer     : emerald-500 · attente : amber-500 · erreur : red-500 — conservés
boutons       : primary = cyan-600 ou blanc sur dark, secondary = bord slate-700
inputs        : fond slate-900/80, bord slate-700, focus cyan
```

### 6.2 Navigation v2 (5 onglets)

```
Mobile : [🏠 Accueil] [📈 Marchés] [💰 Acheter] [📋 Transactions] [👤 Profil]
Desktop : sidebar — Accueil · Marchés · Acheter · Transactions · Portfolio
          · Notifications · KYC · Support · Profil  (+ Admin si RBAC)
```

### 6.3 Accueil (dark)

```
┌──────────────────────────────────────────────┐
│ MG-Exchange            [🔔] [salut Prénom]   │
├──────────────────────────────────────────────┤
│ Valeur des achats            📈 sparkline    │
│ 2 450 000 RWF                                │
│ G et P : — (portefeuille non custodial)      │
├──────┬──────┬──────┬─────────────────────────┤
│ ⬇    │ ⬆    │ ⇄    │ 👤                     │
│Acheter│Vendre│Historique│Profil   (actions)  │
├──────────────────────────────────────────────┤
│ Marchés                     [Tout voir ▸]    │
│ Ⓜ USDT  TetherUS    1 355,00 RWF   +0,42% 🟢│
│ Ⓜ BTC   Bitcoin   135 000 000 RWF  −3,10% 🔴│
│ Ⓜ ETH   Ethereum      350 000 RWF  −1,20% 🔴│
├──────────────────────────────────────────────┤
│ Dernières commandes                          │
│ MGX-…  50 USDT   68 766 RWF   [badge 🟠] ▸  │
└──────────────────────────────────────────────┘
```

### 6.4 Marchés + détail

```
[Favoris ★] [Tous]            tri : Nom | Prix | Var 24 h
┌──────────────────────────────────────────────┐
│ Ⓜ USDT  TetherUS      1 355,00 RWF  +0,42%  │  ← tap → détail
│ Ⓜ BTC   Bitcoin    135 000 000 RWF  −3,10%  │
└──────────────────────────────────────────────┘
Détail : prix actif, réseau disponible, [Acheter] [Vendre] (cyan/white)
```

### 6.5 Portfolio (dérivé des commandes — pas de wallet custodial)

```
Valeur totale achats      2 450 000 RWF
Allocation : USDT 60% | BTC 25% | ETH 15%   (barre cyan/orange/slate)
Soldes connus :
  USDT  50,00    (3 commandes terminées)     ▸ détail
  BTC   0,005    (1 commande en cours)
```

### 6.6 Formulaire VENTE (Acheter ↔ Vendre segmenté sur /buy)

```
[ Acheter | Vendre ]                     ← segmenté, Vendre = outline cyan
Vendre : 12,50 USDT  →  vous recevez 16 812,50 RWF
  (taux 1 355 − frais 1,5 % = 16 937,50 − 125 = …)  récap exact
Numéro Mobile Money à créditer* : [0788……]  Opérateur* [MTN ▾]
Réseau : TRON — adresse de dépôt de la plateforme (copie + confirmation)
☐ Je confirme envoyer vers CETTE adresse, sur CE réseau
[Créer la commande VENTE]
```

### 6.7 Instructions de dépôt (SELL — PAYMENT_PENDING)

```
Commande MGX-… (VENTE)            [En attente 🟠]   ⏳ 44:12
Envoyez EXACTEMENT 12,50 USDT sur TRON (TRC-20)
Adresse : T9yD14…9x7f7      [📋 copier]
⚠ N'envoyez QUE sur ce réseau — autre réseau = perte
[J'ai effectué le dépôt]  → champ TXID (optionnel) [8-128 car.]
```

### 6.8 Dossier admin SELL + payout MoMo

```
VENTE — vérification on-chain
  Dépôt attendu : 12,50 USDT · réseau TRON · adresse plateforme
  TXID déclaré : ab12…  [ouvrir explorer ↗]   [saisir TXID vérifié]
  Montant crypto reçu* : [12.50]   (écart → AMOUNT_MISMATCH)
  [Confirmer] [Rejeter] [Demander info] [Anomalie]  (justification ≥5 car.)

File « Ventes à créditer » (PAYMENT_RECEIVED) :
  [Préparer le crédit] → formulaire payout :
  Opérateur [MTN▾] Numéro [0788…] Montant [16 812,50 RWF]
  Référence opérateur* [________]  Envoyé le [datetime]
  [Enregistrer le MoMo envoyé]  → ledger + CRYPTO_BROADCAST
  [Confirmer le crédit client]  → COMPLETED (ou via confirmations)
```

### 6.9 Ce qui reste HORS SCOPE (ne pas construire)

Futures, marge, chat, discover/feed, earn/staking, TradFi/Alpha, scanner QR,
social/P2P, multi-devises hors RWF, app native.

---

## 7. v3 — Maquettes : paiement PawaPay + notifications (dark theme conservé)

###7.1 Détail commande ACHAT — choix du paiement (`PAYMENT_PENDING`)
Deux cartes côte à côte (mobile : empilées), ton slate-900 + bordures slate-800 :

```
┌─ Paiement Mobile Money ────────────────────────────────┐
│ ◉ PawaPay (push sur votre téléphone)                   │
│   [+250 7…  ▾ MTN MoMo ▾]      [Payer68 766 RWF]      │
│   → PUSH reçu sur le téléphone, validez avec votre PIN │
│ ○ Dépôt manuel (numéro + référence + capture)          │
└────────────────────────────────────────────────────────┘
```
- Sélecteur radio `btn` ; formulaire PawaPay replié tant que non choisi.
- Sous le bouton : note « Le montant exact est débité de votre wallet ;
  la commande passe en vérification après confirmation du provider. »
- État du dépôt (poll `?refresh=1`) : chip de statut PawaPay —
  `ACCEPTED/SUBMITTED` orange « En attente de validation PIN »,
  `COMPLETED` vert « Paiement reçu — en attente de vérification MGX »,
  `FAILED/REJECTED` rouge + motif + bouton « Réessayer » (nouveau depositId).
- Bloc « Dépôt manuel » identique au formulaire actuel (inchangé).

###7.2 Dossier admin — panneau « Paiement PawaPay »
Sous le bloc « Comparaison des montants » (colonne1) :

```
┌─ Paiement PawaPay (provider) ──────────────────────────┐
│ Montant confirmé   68 766 RWF     Devise  RWF          │
│ MSISDN             +25078…         Opérateur MTN_MOMO_RWA│
│ providerTxId       ABC123…         depositId 375f…-…    │
│ Statut             COMPLETED       reçu le 15/12 14:02  │
│ [Voir le payload brut]  (détail last_payload, admin)   │
└────────────────────────────────────────────────────────┘
```
- Le panneau remplace l'affichage « justificatif image » quand le dépôt existe
  (le formulaire de décision reste identique : action, justification ≥5 car.).
- Pré-remplissage : « Référence Mobile Money vérifiée » = `providerTransactionId`,
  « Montant reçu » = montant confirmé.

###7.3 Profil — cartes « Notifications »
```
┌─ Notifications ────────────────────────────────────────┐
│ Push (mobile)      [2 appareils]   Basculer ▸          │
│ WhatsApp           +25078…  ✓      Activé par MGX      │
│ E-mail             client@… ✓                              │
│ Note : l'APK MG-Exchange s'enregistre automatiquement  │
│        (POST /api/me/device-tokens).                   │
└────────────────────────────────────────────────────────┘
```
- Liste des `device_tokens` (plateforme, dernier contact, retirer).

###7.4 Réglages admin — onglet « Canaux »
Trois interrupteurs + état de configuration (secrets jamais affichés) :
```
PawaPay     Actif ✓   [jeton configuré]   sandbox: api.sandbox.pawapay.io
WhatsApp    Actif ✓   [jeton + phone_id]  templates:6/6 mappés
Push FCM    Inactif   [compte service]   0 token enregistré
```
- Bascules → `PUT /api/admin/settings {channels:{…}}` (permission
  `settings.manage` + TOTP, audit `settings.updated`).

###7.5 Hors périmètre v3
Application APK elle-même (le backend et le protocole d'enregistrement sont
prêts), envois programmés (cron), signed-callbacks RFC-9421 (durcissement
optionnel documenté), canaux SMS.

## 8. v3 — Marchés en direct (badge de fraîcheur)

Sur `/markets` (et réutilisé tel quel sur les cartes de l'accueil) :

- **En-tête** : à droite du titre « Marchés », un badge
  `● Live · MAJ 14:32:05` (point vert = taux synchronisés depuis Binance ;
  point orange « Taux manuels » si `sources = MANUAL` seul) + bouton ⟳ de
  rafraîchissement immédiat.
- **Auto-refresh** : les lignes se re-téléchargent toutes les 20 s sans
  rechargement de page (le tri et les favoris sont préservés).
- **Repli** : si la synchro échoue, le badge passe en `● Derniers taux
  14:30:00` (gris) — l'horodatage dit toujours l'âge réel des données, jamais
  de faux « live ».
- Pas de changement de mise en page : dark theme, tri, favoris et `fmtFiat`
  existants conservés.

## 9. v4 — Maquettes : connexion Google + WhatsApp

Sur `/login` (dark theme conservé, carte existante) :

```
┌─────────────────────────────────┐
│ Connexion                       │
│ [email        ]                 │
│ [mot de passe ]                 │
│ [   Se connecter (cyan)   ]     │
│ Mot de passe oublié | Créer…    │
│ ─────── ou continuer avec ───── │
│ [G Continuer avec Google   ]    │  ← bouton plein, bordure slate, icône G
│ ─────── ou par WhatsApp ────── │
│ [ +250 7..  ] [Recevoir le code]│  ← étape1 : numéro E.164 (auto +250)
│ [  6 chiffres      ] [Vérifier] │  ← étape2 : code reçu, « Modifier le numéro »
└─────────────────────────────────┘
```

- Étapes WhatsApp enchaînées dans la même carte (disparition du bloc numéro
  après envoi), compteur discret « Code envoyé au +2507…4567 ».
- Erreurs dans l'`Alert` existant : « Connexion Google non configurée »,
  « WhatsApp non configuré », « Code incorrect ou expiré ».
- `/register` : même bouton Google sous le formulaire (pas de bloc WhatsApp —
  l'inscription WhatsApp est couverte par la première vérification de code).

## 10. v4 — Logos réels des cryptomonnaies

- **Assets** : logos officiels du repo `spothq/cryptocurrency-icons`
  (licence **CC0**, copie locale dans `public/icons/crypto/*.png` — aucun
  appel réseau externe, fonctionne hors ligne). Variante `128/color`
  (logo en couleur, fond transparent).
- **Composant** : `<CryptoIcon symbol="BTC" size={28} />`
  (`src/components/crypto-icon.tsx`) — `onError` → repli pastille lettre
  (comportement actuel) si l'asset manque.
- **Emplacements** :
  1. `/markets` — ligne de tableau : ★ + logo + symbole/nom ;
  2. dashboard (carte « Marchés ») — pastille remplacée par le logo ;
  3. `/buy` (et VENTE) — sélecteur de crypto : logo au-dessus du symbole.
- Tailles :28–32 px, `loading="lazy"`, `alt=""` (décoratif — le symbole
  texte reste la référence accessible).

## 11. v5 — Page d'accueil inspirée d&apos;IZICHANGE (structure + animations)

Identité conservée : **dark navy-950 / cyan** (contrainte v2) — on reprend la
**structure, le rythme et les animations** d&apos;izichange.com, pas son thème clair.

### Sections (dans l&apos;ordre)

1. **Header collant** : logo · menu ancrés (Fonctionnement, Sécurité, Tarifs,
   Support) · Connexion / Ouvrir un compte · burger mobile plein écran.
2. **Hero** : titre à **mots animés en cascade** (stagger), badge,2 CTA,
   visuel **globe** (image générée `public/images/landing/`) avec
   **cartes de transaction flottantes** (« Paiement vérifié · 50 000 RWF »,
   « BTC reçu ») et **points en orbite** — boucles CSS `mgx-float`,
   `mgx-orbit`, `mgx-pulse-ring`.
3. **Ticker live** : bandeau des taux RWF (`/api/catalog`, public) — repli
   silencieux si indisponible (jamais de donnée fabriquée).
4. **Marquee** : moyens de paiement (MTN MoMo, Airtel Money) en boucle
   `mgx-marquee` + bandeau des cryptos avec les **vrais logos** (`CryptoIcon`).
5. **Conversion mockup** (carte CSS, façon izichange) : « Vous payez
   50 000 RWF → Vous recevez ≈ x BTC », mise à jour depuis le ticker.
6. **Étapes01→04** (révélation au scroll, numéros en grand).
7. **Stats** : compteurs animés au scroll (`useCountUp`) — chiffres réels
   (2 niveaux,13 statuts,6 réseaux,100 % preuves).
8. **Sécurité** : cartes avec pastilles d’icônes **flottantes** (tags façon
   izichange Sécurité/Rapidité/Innovation).
9. **Tarifs** (existant, conservé).
10. **Support24/7** : visuel agent + lien vers le chat, réponse garantie
    par ticket — aucun faux « agent en ligne ».
11. **API REST** (équivalent IZICHANGEPAY) : aperçu endpoint + CTA doc.
12. **CTA final** + **footer multi-colonnes** (Contact, Parcours, Services,
    Légal) + réseaux sociaux (icônes lucide, liens `#`).

### Composants

- `src/components/landing/reveal.tsx` — `Reveal` (IntersectionObserver,
  fade-up une fois, respecte `prefers-reduced-motion`).
- `src/components/landing/support-chat.tsx` — bulle flottante (toutes pages
  publiques, masquée sur `/admin`) : panneau chat, questions rapides FAQ,
  réponse automatique via `src/lib/landing-faq.ts` (pur, testé), puis
  escalation « Ouvrir un ticket » (/support si connecté, /login sinon) +
  e-mail. Délai de saisie simulé **uniquement** pour l’assistant, pas
  d’agents fictifs.
- Keyframes ajoutées à `globals.css` : `mgx-float`, `mgx-orbit`,
  `mgx-marquee`, `mgx-fade-up`, `mgx-pulse-ring`, `mgx-gradient-x` — toutes
  désactivées sous `prefers-reduced-motion`.

### Images générées (pas de copie du site d’inspiration)

- `public/images/landing/hero-globe.png` — globe Afrique, réseau cyan, pièces.
- `public/images/landing/support-agent.png` — agent support casque, tons navy.

## 12. Impression / export PDF des factures et reçus

Le bouton « Facture / récapitulatif » (page commande) et « Télécharger la
facture (PDF) » (reçu final) déclenchent `window.print()` → sauvegarde PDF
nativement. Feuille dédiée `@media print` dans `globals.css` :

- **Papier A4** (`@page`, marges15/14 mm) : fond blanc, texte `#111827`,
  bordures gris clair, ombres supprimées (sinon thème sombre → texte blanc
  illisible ou aplat noir si les fonds sont imprimés).
- **Jamais imprimé** : topbar, sidebar, nav basse, bulle de chat, toasts,
  formulaires, boutons, champs (règles `header/nav/aside/form/button/input`
  + `.fixed/.sticky`), pipeline et en-tête écran (`print:hidden`).
- **Ajouts `print:block`** : en-tête document (logo texte, référence,
  statut, date d'édition) + pied de page (mention DEMO, rappel validation
  humaine) — invisibles à l'écran.
- Découpe : `.card, li { break-inside: avoid }` pour ne pas couper un bloc.
- Composants : `CryptoIcon` garde ses couleurs (les PNG ne sont pas
  neutralisés par la règle de fond).
