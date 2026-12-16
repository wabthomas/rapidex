/**
 * Préférences de notification par utilisateur (types partagés client/serveur).
 * Stockées côté serveur dans `user_metadata.notification_preferences`.
 */
export interface NotificationPrefs {
  inApp: boolean;
  email: boolean;
  whatsapp: boolean;
  push: boolean;
}

export const NOTIFICATION_PREF_KEYS = ["inApp", "email", "whatsapp", "push"] as const;

/** Par défaut tous les canaux sont autorisés (comportement historique). */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  inApp: true,
  email: true,
  whatsapp: true,
  push: true,
};

/** Normalise une valeur brute (métadonnée) en préférences complètes. */
export function parseNotificationPrefs(raw: unknown): NotificationPrefs {
  const prefs: NotificationPrefs = { ...DEFAULT_NOTIFICATION_PREFS };
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const key of NOTIFICATION_PREF_KEYS) {
      if (typeof obj[key] === "boolean") prefs[key] = obj[key];
    }
  }
  return prefs;
}
