import { describe, it, expect } from "vitest";
import {
  TRANSITIONS,
  canTransition,
  getTransition,
  transitionsFrom,
  ORDER_STATUSES,
  isTerminal,
  clientStepIndex,
  CLIENT_STEPS,
} from "@/lib/domain/status";

/**
 * Tests des transitions de statut — miroir du seed SQL
 * `order_status_transitions` (la base est l'arbitre via trigger).
 */

describe("machine à états des commandes", () => {
  it("n'autorise jamais DRAFT → COMPLETED (saut d'étapes)", () => {
    expect(canTransition("DRAFT", "COMPLETED")).toBe(false);
  });

  it("n'autorise jamais PAYMENT_PENDING → PAYMENT_RECEIVED (validation sautée)", () => {
    expect(canTransition("PAYMENT_PENDING", "PAYMENT_RECEIVED")).toBe(false);
    expect(canTransition("PAYMENT_SUBMITTED", "PAYMENT_RECEIVED")).toBe(false);
  });

  it("n'autorise jamais un envoi crypto sans paiement confirmé", () => {
    const cryptoEntries = TRANSITIONS.filter((t) =>
      ["CRYPTO_PROCESSING", "CRYPTO_BROADCAST", "BLOCKCHAIN_CONFIRMING"].includes(t.to),
    );
    for (const t of cryptoEntries) {
      expect(
        ["PAYMENT_RECEIVED", "CRYPTO_PROCESSING", "CRYPTO_BROADCAST", "DISPUTED", "REFUND_PENDING"].includes(t.from),
        `${t.from} → ${t.to} ne devrait pas exister`,
      ).toBe(true);
    }
    expect(canTransition("PAYMENT_SUBMITTED", "CRYPTO_PROCESSING")).toBe(false);
    expect(canTransition("PAYMENT_UNDER_REVIEW", "CRYPTO_PROCESSING")).toBe(false);
    expect(canTransition("DRAFT", "CRYPTO_PROCESSING")).toBe(false);
  });

  it("toutes les décisions administratives exigent un commentaire", () => {
    const adminDecisions: [string, string][] = [
      ["PAYMENT_UNDER_REVIEW", "PAYMENT_RECEIVED"],
      ["PAYMENT_UNDER_REVIEW", "REJECTED"],
      ["PAYMENT_UNDER_REVIEW", "PAYMENT_SUBMITTED"],
      ["PAYMENT_UNDER_REVIEW", "DISPUTED"],
      ["PAYMENT_PENDING", "REJECTED"],
    ];
    for (const [from, to] of adminDecisions) {
      const t = getTransition(from as never, to as never);
      expect(t, `${from} → ${to} doit exister`).not.toBeNull();
      expect(t!.requiresComment, `${from} → ${to} doit exiger un commentaire`).toBe(true);
    }
  });

  it("la confirmation financière exige la permission payments.confirm", () => {
    const t = getTransition("PAYMENT_UNDER_REVIEW", "PAYMENT_RECEIVED")!;
    expect(t.permission).toBe("payments.confirm");
  });

  it("chaque transition référence une permission existante ou null (système/client)", () => {
    for (const t of TRANSITIONS) {
      if (t.permission !== null) {
        expect(t.permission).toMatch(/^[a-z]+\.[a-z_]+$/);
      }
    }
  });

  it("le parcours client nominal est séquentiel et aboutit à COMPLETED", () => {
    const happyPath = [
      "DRAFT",
      "PAYMENT_PENDING",
      "PAYMENT_SUBMITTED",
      "PAYMENT_UNDER_REVIEW",
      "PAYMENT_RECEIVED",
      "CRYPTO_PROCESSING",
      "CRYPTO_BROADCAST",
      "BLOCKCHAIN_CONFIRMING",
      "COMPLETED",
    ] as const;
    for (let i = 0; i < happyPath.length - 1; i++) {
      expect(
        canTransition(happyPath[i], happyPath[i + 1]),
        `${happyPath[i]} → ${happyPath[i + 1]} doit être autorisée`,
      ).toBe(true);
    }
  });

  it("COMPLETED et REFUNDED sont terminaux (aucune sortie sauf contestation)", () => {
    expect(transitionsFrom("COMPLETED").map((t) => t.to)).toEqual(["DISPUTED"]);
    expect(transitionsFrom("REFUNDED")).toEqual([]);
    expect(isTerminal("COMPLETED")).toBe(true);
    expect(isTerminal("REFUNDED")).toBe(true);
    expect(isTerminal("PAYMENT_PENDING")).toBe(false);
  });

  it("REFUNDED n'a aucune transition sortante (absorbe l'état)", () => {
    expect(TRANSITIONS.filter((t) => t.from === "REFUNDED")).toHaveLength(0);
  });

  it("les 13 statuts du cahier des charges sont couverts", () => {
    expect(ORDER_STATUSES).toHaveLength(13);
    const used = new Set(TRANSITIONS.flatMap((t) => [t.from, t.to]));
    for (const s of ORDER_STATUSES) {
      expect(used.has(s), `statut ${s} absent des transitions`).toBe(true);
    }
  });

  it("l'index client positionne correctement les étapes", () => {
    expect(CLIENT_STEPS).toHaveLength(4);
    expect(clientStepIndex("DRAFT")).toBe(-1);
    expect(clientStepIndex("PAYMENT_PENDING")).toBe(0);
    expect(clientStepIndex("PAYMENT_SUBMITTED")).toBe(1);
    expect(clientStepIndex("PAYMENT_UNDER_REVIEW")).toBe(1);
    expect(clientStepIndex("PAYMENT_RECEIVED")).toBe(2);
    expect(clientStepIndex("BLOCKCHAIN_CONFIRMING")).toBe(2);
    expect(clientStepIndex("COMPLETED")).toBe(3);
    expect(clientStepIndex("REJECTED")).toBe(-1);
  });

  it("aucune transition n'est un no-op (from ≠ to)", () => {
    for (const t of TRANSITIONS) {
      expect(t.from).not.toBe(t.to);
    }
  });

  it("toute transition depuis un statut confirmé vers un rejet est commentée", () => {
    const fromReceived = transitionsFrom("PAYMENT_RECEIVED");
    const toReject = fromReceived.find((t) => t.to === "REJECTED");
    // PAYMENT_RECEIVED ne peut pas aller directement à REJECTED (doit passer par litige/remboursement)
    expect(toReject).toBeUndefined();
  });
});
