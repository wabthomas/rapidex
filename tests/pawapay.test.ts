import { describe, it, expect } from "vitest";
import {
  buildDepositBody,
  decideDepositStatus,
  evaluateCompletion,
} from "@/lib/services/pawapay";

describe("buildDepositBody", () => {
  it("construit un dépôt conforme v2 (UUID persisté, montant string, RWF, payer MMO)", () => {
    const body = buildDepositBody({
      depositId: "8d2a4f6e-1c3b-4f2a-9d5e-0a1b2c3d4e5f",
      amount: "15000",
      currency: "RWF",
      phoneNumber: "+250781234567",
      provider: "MTN_MOMO_RWA",
      customerMessage: "MGX-ABCDEF01",
      orderId: "7d2a4f6e-1c3b-4f2a-9d5e-0a1b2c3d4e5f",
    });

    expect(body.depositId).toBe("8d2a4f6e-1c3b-4f2a-9d5e-0a1b2c3d4e5f");
    expect(body.amount).toBe("15000");
    expect(body.currency).toBe("RWF");
    expect(body.payer).toEqual({
      type: "MMO",
      accountDetails: { phoneNumber: "+250781234567", provider: "MTN_MOMO_RWA" },
    });
    expect(body.customerMessage).toBe("MGX-ABCDEF01");
    expect(body.metadata).toEqual([{ orderId: "7d2a4f6e-1c3b-4f2a-9d5e-0a1b2c3d4e5f" }]);
  });

  it("omet le provider absent (détection automatique côté PawaPay)", () => {
    const body = buildDepositBody({
      depositId: "8d2a4f6e-1c3b-4f2a-9d5e-0a1b2c3d4e5f",
      amount: "5000",
      currency: "RWF",
      phoneNumber: "+250781234567",
      provider: null,
      customerMessage: "MGX-00000001",
      orderId: "7d2a4f6e-1c3b-4f2a-9d5e-0a1b2c3d4e5f",
    });
    expect(body.payer).toEqual({
      type: "MMO",
      accountDetails: { phoneNumber: "+250781234567" },
    });
  });

  it("tronque customerMessage à 22 caractères (limite provider)", () => {
    const body = buildDepositBody({
      depositId: "8d2a4f6e-1c3b-4f2a-9d5e-0a1b2c3d4e5f",
      amount: "1000",
      currency: "RWF",
      phoneNumber: "+250781234567",
      customerMessage: "MGX-0123456789ABCDEF0123456789",
      orderId: "7d2a4f6e-1c3b-4f2a-9d5e-0a1b2c3d4e5f",
    });
    expect((body.customerMessage as string).length).toBe(22);
  });
});

describe("decideDepositStatus", () => {
  it("mappe les statuts distants vers l'état local", () => {
    expect(decideDepositStatus("INITIATED", "ACCEPTED")).toBe("ACCEPTED");
    expect(decideDepositStatus("ACCEPTED", "ACCEPTED")).toBeNull(); // déjà à ce stade
    expect(decideDepositStatus("INITIATED", "SUBMITTED")).toBe("SUBMITTED");
    expect(decideDepositStatus("ACCEPTED", "PROCESSING")).toBe("SUBMITTED");
    expect(decideDepositStatus("ACCEPTED", "COMPLETED")).toBe("COMPLETED");
    expect(decideDepositStatus("SUBMITTED", "FAILED")).toBe("FAILED");
    expect(decideDepositStatus("ACCEPTED", "NOT_FOUND")).toBe("NOT_FOUND");
  });

  it("n'agit jamais sur un dépôt déjà final (idempotence)", () => {
    expect(decideDepositStatus("COMPLETED", "FAILED")).toBeNull();
    expect(decideDepositStatus("FAILED", "COMPLETED")).toBeNull();
    expect(decideDepositStatus("REJECTED", "COMPLETED")).toBeNull();
  });

  it("statut distant inconnu ou absent → no-op", () => {
    expect(decideDepositStatus("INITIATED", null)).toBeNull();
    expect(decideDepositStatus("INITIATED", "WEIRD")).toBeNull();
    expect(decideDepositStatus("INITIATED", "REJECTED")).toBeNull(); // REJECTED n'existe qu'à l'initiation
  });
});

describe("evaluateCompletion", () => {
  const order = { total_fiat_amount: "15000", fiat_currency: "RWF" };

  it("COMPLETED conforme → ok (la validation financière admin reste séparée)", () => {
    expect(evaluateCompletion(order, { amount: "15000.00", currency: "RWF" })).toEqual({
      ok: true,
    });
    expect(evaluateCompletion(order, { amount: "15000.000000", currency: "rwf" })).toEqual({
      ok: true,
    });
  });

  it("écart de montant → jamais validé", () => {
    expect(evaluateCompletion(order, { amount: "15000.01", currency: "RWF" })).toEqual({
      ok: false,
      reason: "amount_mismatch",
    });
    expect(evaluateCompletion(order, { amount: "9999", currency: "RWF" })).toEqual({
      ok: false,
      reason: "amount_mismatch",
    });
  });

  it("montant absent ou devise non conforme → refus", () => {
    expect(evaluateCompletion(order, { currency: "RWF" })).toEqual({
      ok: false,
      reason: "amount_missing",
    });
    expect(evaluateCompletion(order, { amount: "15000", currency: "USD" })).toEqual({
      ok: false,
      reason: "currency_mismatch",
    });
  });
});
