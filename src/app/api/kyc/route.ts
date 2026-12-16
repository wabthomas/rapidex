import { apiHandler } from "@/lib/api/http";
import { badRequest } from "@/lib/services/errors";
import { submitKyc } from "@/lib/services/users";
import { resolveActor } from "@/lib/services/authz";

/** POST /api/kyc — soumission de la vérification d'identité (multipart). */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const actor = await resolveActor();
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw badRequest("Formulaire multipart invalide");
    }

    const front = form.get("documentFront");
    const selfie = form.get("selfie");
    if (!(front instanceof File) || !(selfie instanceof File)) {
      throw badRequest("Photo de la pièce d'identité et selfie requis");
    }

    await submitKyc({
      actor,
      documentType: String(form.get("documentType") ?? ""),
      documentNumber: String(form.get("documentNumber") ?? ""),
      country: String(form.get("country") ?? "RW"),
      documentFront: {
        bytes: new Uint8Array(await front.arrayBuffer()),
        contentType: front.type,
      },
      selfie: {
        bytes: new Uint8Array(await selfie.arrayBuffer()),
        contentType: selfie.type,
      },
    });

    return { status: "PENDING" };
  });
}
