import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Notifications — inventaire des types (cahier des charges §8).
 * Canal IN_APP fonctionnel ; canal EMAIL : point d'accroche documenté
 * pour le worker de notifications (phase ultérieure).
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
  const rows: Array<Record<string, unknown>> = [
    {
      user_id: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data ?? {},
      channel: "IN_APP",
    },
  ];
  if (input.withEmail) {
    rows.push({
      user_id: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      data: input.data ?? {},
      channel: "EMAIL",
    });
  }
  const { error } = await supabase.from("notifications").insert(rows);
  if (error) console.error("[notifications] échec d'insertion :", error);
}
