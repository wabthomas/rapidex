import { apiHandler, readJson } from "@/lib/api/http";
import { handlePawapayCallback } from "@/lib/services/pawapay";

/**
 * POST /api/webhooks/pawapay — callback PawaPay (dépôt finalisé).
 *
 * Public par conception (exclu du middleware d'auth, cf. matcher) :
 * la confiance vient du **re-check serveur** `GET /v2/deposits/{id}` ;
 * sans réseau, seuls les callbacks concernant un dépôt que NOUS avons
 * créé, au montant/devise enregistrés, sont appliqués. Idempotent :
 * un callback reçu deux fois est un no-op. Répond200 rapidement
 * (PawaPay rejoue8 fois /25 min sinon).
 */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const body = await readJson(req);
    const result = await handlePawapayCallback(body);
    return result;
  });
}
