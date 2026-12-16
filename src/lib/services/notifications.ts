import { createAdminClient } from "@/lib/supabase/admin";
import { getSettings } from "@/lib/services/pricing";
import { sendWhatsAppIfEnabled } from "@/lib/services/whatsapp";
import { sendPushIfEnabled } from "@/lib/services/push";
import { getNotificationPrefs } from "@/lib/services/notification-prefs";

/**
 * Notifications — inventaire des types (cahier des charges §8).
 * Canaux : IN_APP (fil) + EMAIL (worker futur) + dispatch sortant
 * best-effort WHATSAPP (Meta Cloud API) et PUSH (FCM v1) — voir §12 de
 * architecture.md. Une panne d'un canal externe n'interrompt jamais
 * le flux métier : elle devient une ligne `notification_deliveries`.
 */
export const NOTIFICATION_TYPES = [
  "order.created",
  "payment.instructions_available",
  "payment.submitted",
  "payment.under_review",
  "payment.confirmed",
  "payment.rejected",
  "payment.info_requested",
  "crypto.processing",
  "crypto.sent",
  "blockchain.confirmed",
  "order.completed",
  "refund.completed",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Insère aussi une ligne canal EMAIL pour le worker futur */
  withEmail?: boolean;
}

export async function notifyUser(input: NotifyInput): Promise<void> {
  const supabase = createAdminClient();
  const prefs = await getNotificationPrefs(input.userId);
  const rows: Array<Record<string, unknown>> = [];
  if (prefs.inApp) {
    rows.push({
      user_id: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data ?? {},
      channel: "IN_APP",
    });
  }
  if (input.withEmail && prefs.email) {
    rows.push({
      user_id: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data ?? {},
      channel: "EMAIL",
    });
  }
  if (rows.length > 0) {
    const { error } = await supabase.from("notifications").insert(rows);
    if (error) console.error("[notifications] échec d'insertion :", error);
  }

  // Dispatch sortant best-effort (WhatsApp + Push) — jamais une exception
  try {
    const settings = await getSettings();
    await Promise.all([
      prefs.whatsapp
        ? sendWhatsAppIfEnabled({
            userId: input.userId,
            userPhone: await resolveUserPhone(input.userId),
            type: input.type,
            title: input.title,
            body: input.body,
            data: input.data ?? {},
            settings,
          })
        : Promise.resolve(),
      prefs.push
        ? sendPushIfEnabled({
            userId: input.userId,
            type: input.type,
            title: input.title,
            body: input.body,
            data: input.data ?? {},
            settings,
          })
        : Promise.resolve(),
    ]);
  } catch (e) {
    console.error("[notifications] dispatch sortant :", e);
  }
}

/** Téléphone de l'utilisateur pour WhatsApp (null = pas de numéro). */
async function resolveUserPhone(userId: string): Promise<string | null> {
  try {
    const supabase = createAdminClient();
    const { data } = await supabase
      .from("users")
      .select("phone")
      .eq("id", userId)
      .maybeSingle();
    return (data as { phone: string | null } | null)?.phone ?? null;
  } catch {
    return null;
  }
}
