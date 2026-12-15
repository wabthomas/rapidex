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
Pipeline (7 cases, cyan = fait, orange = courant) :
  Commande → Paiement → Déclaré → Vérification → Reçu → Envoyé → Confirmé → Terminé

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
