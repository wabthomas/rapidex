import { createAdminClient } from "@/lib/supabase/admin";
import type { NotificationDeliveryRow } from "@/lib/types/db";
import type { NotificationType } from "@/lib/services/notifications";

/**
 * Notifications WhatsApp via **Meta WhatsApp Cloud API** (messages template).
 *
 * - Activation : platform_settings.whatsapp_enabled + WHATSAPP_TOKEN +
 *   WHATSAPP_PHONE_NUMBER_ID (variables d'environnement, jamais en base).
 * - Templates par événement : noms par défaut ci-dessous, surchargeables via
 *   l'env JSON WHATSAPP_TEMPLATES ("payment.confirmed":"mon_template",…).
 *   Les templates doivent être approuvés côté Meta (paramètre {1} = référence).
 * - Chaque tentative écrit une ligne `notification_deliveries`
 *   (SENT / FAILED / SKIPPED) — le flux métier n'est jamais interrompu.
 */

const TIMEOUT_MS = 5000;

const DEFAULT_TEMPLATES: Partial<Record<NotificationType, string>> = {
  "payment.submitted": "payment_submitted",
  "payment.confirmed": "payment_confirmed",
  "payment.rejected": "payment_rejected",
  "crypto.sent": "crypto_sent",
  "order.completed": "order_completed",
  "refund.completed": "refund_completed",
};

export function getWhatsAppTemplates(): Partial<Record<NotificationType, string>> {
  const raw = process.env.WHATSAPP_TEMPLATES;
  if (!raw) return DEFAULT_TEMPLATES;
  try {
    const parsed = JSON.parse(raw) as Record<string, string>;
    return { ...DEFAULT_TEMPLATES, ...parsed };
  } catch {
    return DEFAULT_TEMPLATES;
  }
}

export function isWhatsAppConfiguredEnv(): boolean {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

/** Normalise un numéro en E.164 (+…) pour l'API Meta. */
export function toE164(phone: string): string | null {
  const trimmed = phone.replace(/[\s().-]/g, "");
  if (!/^\+?\d{6,15}$/.test(trimmed)) return null;
  if (trimmed.startsWith("+")) return trimmed;
  // Format local rwandais : 07… → +2507…
  if (/^0\d{9}$/.test(trimmed)) return `+250${trimmed.slice(1)}`;
  return `+${trimmed}`;
}

/** Corps du message template (testable sans réseau). */
export function buildTemplateMessage(params: {
  to: string;
  templateName: string;
  reference: string;
}): Record<string, unknown> {
  return {
    type: "template",
    to: params.to,
    template: {
      name: params.templateName,
      language: { code: "fr" },
      components: [
        {
          type: "body",
          parameters: [{ type: "text", text: params.reference }],
        },
      ],
    },
  };
}

interface WhatsAppSendInput {
  userId: string;
  userPhone: string | null;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  settings: Record<string, unknown>;
}

/**
 * Envoie une notification WhatsApp (best-effort).
 * Jamais une exception propagée : tout devient une ligne de livraison.
 */
export async function sendWhatsAppIfEnabled(input: WhatsAppSendInput): Promise<void> {
  if (input.settings["whatsapp_enabled"] !== true) return;
  if (!isWhatsAppConfiguredEnv()) return;

  const templateName = getWhatsAppTemplates()[input.type];
  const to = input.userPhone ? toE164(input.userPhone) : null;
  const supabase = createAdminClient();

  // Pas de template pour cet événement ou pas de numéro : SKIPPED tracé
  if (!templateName || !to) {
    await insertDelivery(supabase, {
      user_id: input.userId,
      channel: "WHATSAPP",
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data,
      status: "SKIPPED",
      error: !templateName ? "no_template" : "no_phone",
      attempts: 0,
    });
    return;
  }

  const payload = buildTemplateMessage({
    to,
    templateName,
    reference: String(input.data["reference"] ?? input.title),
  });

  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string };
    };
    if (!res.ok || json.error) {
      await insertDelivery(supabase, {
        user_id: input.userId,
        channel: "WHATSAPP",
        type: input.type,
        title: input.title,
        body: input.body,
        data: input.data,
        status: "FAILED",
        error: (json.error?.message ?? `HTTP ${res.status}`).slice(0, 500),
        attempts: 1,
      });
      return;
    }
    await insertDelivery(supabase, {
      user_id: input.userId,
      channel: "WHATSAPP",
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data,
      status: "SENT",
      provider_message_id: json.messages?.[0]?.id ?? null,
      attempts: 1,
    });
  } catch (e) {
    await insertDelivery(supabase, {
      user_id: input.userId,
      channel: "WHATSAPP",
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data,
      status: "FAILED",
      error: String(e).slice(0, 500),
      attempts: 1,
    });
  }
}

async function insertDelivery(
  supabase: ReturnType<typeof createAdminClient>,
  row: Partial<NotificationDeliveryRow> & {
    user_id: string;
    channel: "WHATSAPP";
    type: string;
    title: string;
    body: string;
    status: NotificationDeliveryRow["status"];
  },
): Promise<void> {
  const { error } = await supabase.from("notification_deliveries").insert({
    user_id: row.user_id,
    channel: row.channel,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data ?? {},
    status: row.status,
    provider_message_id: row.provider_message_id ?? null,
    error: row.error ?? null,
    attempts: row.attempts ?? 0,
  });
  if (error) console.error("[whatsapp] livraison non journalisée :", error.message);
}
