/**
 * FAQ de l'accueil — réponse automatique du chat support (pur, testé).
 * Aucun agent fictif : la conversation aboutit toujours à un canal réel
 * (ticket / e-mail).
 */

export interface FaqEntry {
  /** Mots-clés déclencheurs (minuscules, sans accent). */
  keys: string[];
  answer: string;
}

export const FAQ_ENTRIES: FaqEntry[] = [
  {
    keys: ["acheter", "achat", "comment acheter", "premier", "debuter", "commencer"],
    answer:
      "Pour acheter : créez un compte, choisissez la crypto et le montant, payez par MTN Mobile Money ou Airtel Money, déclarez votre paiement — notre équipe vérifie la réception réelle des fonds avant tout envoi crypto.",
  },
  {
    keys: ["vendre", "vente", "revendre", "convertir en rwf"],
    answer:
      "Pour vendre : envoyez vos crypto à l'adresse de dépôt indiquée, déclarez la transaction, et après confirmation réseau votre paiement Mobile Money est vérifié puis versé par notre équipe.",
  },
  {
    keys: ["delai", "duree", "temps", "rapide", "combien de temps", "vite"],
    answer:
      "Chaque commande est traitée dès réception du paiement : la vérification humaine prend généralement quelques minutes en heures ouvrables, puis le transfert réseau dépend des confirmations blockchain (BTC ~10 min, RWF MoMo quasi immédiat).",
  },
  {
    keys: ["frais", "tarif", "commission", "cout", "combien"],
    answer:
      "Frais de service de 1,5 % (plancher 500 RWF), affichés dans le récapitulatif avant validation — aucun frais caché. Le taux de change est synchronisé en continu avec le marché.",
  },
  {
    keys: ["kyc", "verif", "identite", "piece", "document", "justificatif"],
    answer:
      "La vérification d'identité (KYC) est demandée au-delà du seuil réglementaire : pièce d'identité ou passeport via votre espace /kyc. Pour le paiement, une capture seule n'est jamais acceptée : nous confirmons la réception réelle des fonds.",
  },
  {
    keys: ["securite", "securise", "confiance", "fraude", "arnaques"],
    answer:
      "Sécurité : validation financière humaine avant tout envoi, références de paiement uniques (anti-réutilisation), adresses de portefeuille validées par réseau, double entry accounting et journal d'audit complet.",
  },
  {
    keys: ["momo", "mobile money", "mtn", "airtel", "paiement"],
    answer:
      "Paiements acceptés : MTN Mobile Money et Airtel Money (RWF) — le push PawaPay arrive aussi pour valider directement depuis votre téléphone.",
  },
  {
    keys: ["support", "aide", "contact", "problem", "litige", "reclamation"],
    answer:
      "Je peux orienter directement : ouvrez un ticket depuis votre espace (menu Support) — l'équipe répond avec traçabilité. Pour un écrit : support@mg-exchange.example.",
  },
];

/** Réponse automatique : mots-clés → FAQ, sinon orientation support. */
export function answerFaq(input: string): string {
  const q = input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  if (!q) {
    return "Posez votre question — ou choisissez une question rapide ci-dessous.";
  }
  for (const entry of FAQ_ENTRIES) {
    if (entry.keys.some((k) => q.includes(k))) return entry.answer;
  }
  return "Je n'ai pas de réponse automatique pour cela — ouvrez un ticket (bouton ci-dessous) et l'équipe MGX vous répond avec traçabilité.";
}

/** Questions proposées en raccourcis. */
export const FAQ_CHIPS: { label: string; ask: string }[] = [
  { label: "Comment acheter ?", ask: "Comment acheter des cryptomonnaies ?" },
  { label: "Délais ?", ask: "Combien de temps prend une transaction ?" },
  { label: "Frais ?", ask: "Quels sont les frais ?" },
  { label: "Sécurité ?", ask: "Comment la plateforme est-elle sécurisée ?" },
];
