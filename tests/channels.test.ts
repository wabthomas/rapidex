import { describe, it, expect, afterEach } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import { buildFcmJwt, buildFcmMessage } from "@/lib/services/push";
import { buildTemplateMessage, toE164, getWhatsAppTemplates } from "@/lib/services/whatsapp";

describe("toE164", () => {
  it("normalise les formats locaux rwandais", () => {
    expect(toE164("0781234567")).toBe("+250781234567");
    expect(toE164("+250 781 234 567")).toBe("+250781234567");
    expect(toE164("250781234567")).toBe("+250781234567");
  });

  it("retourne null quand le numéro est incomplet ou vide", () => {
    expect(toE164("123")).toBeNull();
    expect(toE164("")).toBeNull();
  });

  it("conserve les formats internationaux valides", () => {
    expect(toE164("+33612345678")).toBe("+33612345678");
  });
});

describe("getWhatsAppTemplates", () => {
  const saved = process.env.WHATSAPP_TEMPLATES;
  afterEach(() => {
    if (saved === undefined) delete process.env.WHATSAPP_TEMPLATES;
    else process.env.WHATSAPP_TEMPLATES = saved;
  });

  it("décrit les6 templates Meta attendus", () => {
    delete process.env.WHATSAPP_TEMPLATES;
    const t = getWhatsAppTemplates();
    expect(Object.keys(t).sort()).toEqual([
      "crypto.sent",
      "order.completed",
      "payment.confirmed",
      "payment.rejected",
      "payment.submitted",
      "refund.completed",
    ]);
    expect(t["payment.submitted"]).toBe("payment_submitted");
  });

  it("surcharge les noms via l'env JSON sans perdre les autres", () => {
    process.env.WHATSAPP_TEMPLATES = JSON.stringify({ "payment.submitted": "mon_template" });
    const t = getWhatsAppTemplates();
    expect(t["payment.submitted"]).toBe("mon_template");
    expect(t["crypto.sent"]).toBe("crypto_sent");
  });

  it("retombe sur les défauts si l'env JSON est invalide", () => {
    process.env.WHATSAPP_TEMPLATES = "{pas-du-json";
    expect(getWhatsAppTemplates()["payment.submitted"]).toBe("payment_submitted");
  });
});

describe("buildTemplateMessage", () => {
  it("construit le message template Meta (langue fr, paramètre {1} = référence)", () => {
    const msg = buildTemplateMessage({
      to: "+250781234567",
      templateName: "payment_submitted",
      reference: "MGX-ABCDEF01",
    });

    expect(msg).toEqual({
      type: "template",
      to: "+250781234567",
      template: {
        name: "payment_submitted",
        language: { code: "fr" },
        components: [
          { type: "body", parameters: [{ type: "text", text: "MGX-ABCDEF01" }] },
        ],
      },
    });
  });
});

describe("buildFcmJwt (clé de service FCM)", () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  it("produit un JWT RS256 signé avec iss/scope/aud et exp = iat + 1h", () => {
    const jwt = buildFcmJwt({
      clientEmail: "firebase-adminsdk@test.iam.gserviceaccount.com",
      privateKeyPem: pem,
      nowSeconds: 1_800_000_000,
    });

    const header = JSON.parse(Buffer.from(jwt.header, "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(jwt.payload, "base64url").toString("utf8"));

    expect(header).toEqual({ alg: "RS256", typ: "JWT" });
    expect(payload.iss).toBe("firebase-adminsdk@test.iam.gserviceaccount.com");
    expect(payload.scope).toBe("https://www.googleapis.com/auth/firebase.messaging");
    expect(payload.aud).toBe("https://oauth2.googleapis.com/token");
    expect(payload.iat).toBe(1_800_000_000);
    expect(payload.exp).toBe(1_800_000_000 + 3600);

    // Vérification cryptographique de la signature
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${jwt.header}.${jwt.payload}`);
    expect(verifier.verify(privateKey, jwt.signature, "base64url")).toBe(true);
    expect(jwt.serialized).toBe(`${jwt.header}.${jwt.payload}.${jwt.signature}`);
  });

  it("gère la clé PEM avec échappements \\n (format env Google)", () => {
    const escaped = pem.replace(/\n/g, "\\n");
    const jwt = buildFcmJwt({ clientEmail: "e@x.iam.gserviceaccount.com", privateKeyPem: escaped });
    expect(jwt.signature.length).toBeGreaterThan(10);
  });
});

describe("buildFcmMessage", () => {
  it("construit le corps FCM avec notification et data stringifiées", () => {
    const msg = buildFcmMessage({
      token: "device-token-abc",
      title: "Paiement reçu",
      body: "Votre commande MGX-01234567 est confirmée.",
      data: { reference: "MGX-01234567", amount: 15000 },
    });

    expect(msg).toEqual({
      message: {
        token: "device-token-abc",
        notification: {
          title: "Paiement reçu",
          body: "Votre commande MGX-01234567 est confirmée.",
        },
        data: { reference: "MGX-01234567", amount: "15000" },
      },
    });
  });

  it("accepte un appel sans data", () => {
    const msg = buildFcmMessage({ token: "t", title: "a", body: "b" });
    expect((msg.message as { data: Record<string, string> }).data).toEqual({});
  });
});
