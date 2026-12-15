import { apiHandler } from "@/lib/api/http";
import { badRequest } from "@/lib/services/errors";
import { submitPayment } from "@/lib/services/payments";
import { resolveActor } from "@/lib/services/authz";

/**
 * POST /api/orders/[reference]/submission — dépôt de la preuve de paiement
 * (multipart/form-data : senderNumber, senderName, transactionReference,
 * paidAt, declaredAmount, confirmationDeclared, proof).
 */
export async function POST(req: Request, ctx: { params: Promise<{ reference: string }> }) {
  return apiHandler(async () => {
    const { reference } = await ctx.params;
    const actor = await resolveActor();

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
