import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest } from "@/lib/services/errors";
import {
  DEFAULT_NOTIFICATION_PREFS,
  parseNotificationPrefs,
  type NotificationPrefs,
} from "@/lib/notification-prefs";

/** Lit les préférences d'un utilisateur (repli sur les valeurs par défaut). */
export async function getNotificationPrefs(userId: string): Promise<NotificationPrefs> {
  try {
    const { data, error } = await createAdminClient().auth.admin.getUserById(userId);
    if (error || !data.user) return { ...DEFAULT_NOTIFICATION_PREFS };
    const metadata = data.user.user_metadata as Record<string, unknown> | null | undefined;
    return parseNotificationPrefs(metadata?.notification_preferences);
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

/** Enregistre les préférences (fusion avec les autres métadonnées existantes). */
export async function updateNotificationPrefs(
  userId: string,
  prefs: NotificationPrefs,
): Promise<void> {
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user) throw badRequest("Compte introuvable");
  const metadata = {
    ...(data.user.user_metadata ?? {}),
    notification_preferences: prefs,
  };
  const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
    user_metadata: metadata,
  });
  if (updateError) throw badRequest("Enregistrement des préférences de notification impossible");
}
