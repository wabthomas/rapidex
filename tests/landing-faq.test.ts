import { describe, it, expect } from "vitest";
import { answerFaq, FAQ_ENTRIES, FAQ_CHIPS } from "@/lib/landing-faq";

describe("answerFaq", () => {
  it("répond à une question d'achat", () => {
    const a = answerFaq("Comment acheter des BTC ?");
    expect(a).toContain("MTN Mobile Money");
    expect(a).toContain("vérifie");
  });

  it("répond aux questions de frais, délais et sécurité", () => {
    expect(answerFaq("Quels sont les frais ?")).toContain("1,5 %");
    expect(answerFaq("Combien de temps ça prend ?")).toContain("blockchain");
    expect(answerFaq("C'est sécurisé ?")).toContain("audit");
  });

  it("fonctionne sans accents ni casse", () => {
    expect(answerFaq("VENDRE mes CRYPTOS")).toContain("dépôt");
    expect(answerFaq("  Kyc obligatoire ? ")).toContain("KYC");
  });

  it("oriente vers le support par défaut (aucun blocage)", () => {
    const a = answerFaq("zzz question inconnue xyz");
    expect(a).toContain("ticket");
  });

  it("gère une saisie vide", () => {
    expect(answerFaq("")).toContain("question");
    expect(answerFaq("   ")).toContain("question");
  });
});

describe("FAQ structure", () => {
  it("chaque entrée a des mots-clés non vides et un texte exploitable", () => {
    expect(FAQ_ENTRIES.length).toBeGreaterThanOrEqual(6);
    for (const e of FAQ_ENTRIES) {
      expect(e.keys.length).toBeGreaterThan(0);
      expect(e.answer.length).toBeGreaterThan(40);
    }
  });

  it("les chips de raccourci pointent vers des entrées existantes", () => {
    expect(FAQ_CHIPS.length).toBeGreaterThanOrEqual(3);
    for (const c of FAQ_CHIPS) {
      const answer = answerFaq(c.ask);
      // Une question proposée ne doit jamais tomber sur le repli générique
      expect(answer).not.toContain("pas de réponse automatique");
    }
  });
});
