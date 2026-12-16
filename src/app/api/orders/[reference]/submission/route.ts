import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { badRequest } from "@/lib/services/errors";
import { submitPayment, submitSellDeposit } from "@/lib/services/payments";
import { resolveActor } from "@/lib/services/authz";

/**
 * POST /api/orders/[reference]/submission
 *  - BUY  : multipart/form-data (senderNumber, senderName, transactionReference,
 *           paidAt, declaredAmount, confirmationDeclared, proof)
 *  - SELL : JSON { txid? } — déclaration du dépôt crypto (TXID optionnel)
 */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { reference } = await ctx.params;
    const actor = await resolveActor();
    const contentType = req.headers.get("content-type") ?? "";

    // --- VENTE : déclaration de dépôt crypto (JSON) ---
    if (contentType.includes("application/json")) {
      const body = await readJson(req);
      const input = z
        .object({
          txid: z
            .string()
            .trim()
            .min(8, "TXID trop court (8 caractères min)")
            .max(128, "TXID trop long (128 caractères max)")
            .optional(),
        })
        .parse(body);
      await submitSellDeposit({
        actor,
        reference: reference.toUpperCase(),
        txid: input.txid ?? null,
      });
      return { status: "PAYMENT_SUBMITTED" };
    }

    // --- ACHAT : justificatif de paiement (multipart) ---
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw badRequest("Formulaire multipart invalide");
    }

    const file = form.get("proof");
    if (!(file instanceof File)) throw badRequest("Justificatif requis (JPG, PNG, WEBP)");
    const confirmation = form.get("confirmationDeclared");
    if (confirmation !== "true") {
      throw badRequest("Vous devez confirmer la déclaration de paiement");
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    const { submissionId } = await submitPayment({
      actor,
      reference: reference.toUpperCase(),
      senderNumber: String(form.get("senderNumber") ?? ""),
      senderName: form.get("senderName") ? String(form.get("senderName")) : null,
      transactionReference: String(form.get("transactionReference") ?? ""),
      paidAt: String(form.get("paidAt") ?? ""),
      declaredAmount: String(form.get("declaredAmount") ?? ""),
      file: { bytes, filename: file.name, contentType: file.type },
    });

    return { submissionId, status: "PAYMENT_SUBMITTED" };
  });
}
