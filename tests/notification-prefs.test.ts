import { describe, it, expect } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_PREF_KEYS,
  parseNotificationPrefs,
} from "@/lib/notification-prefs";

describe("préférences de notification", () => {
  it("active tous les canaux par défaut (comportement historique)", () => {
    expect(DEFAULT_NOTIFICATION_PREFS).toEqual({
      inApp: true,
      email: true,
      whatsapp: true,
      push: true,
    });
    expect(parseNotificationPrefs(null)).toEqual(DEFAULT_NOTIFICATION_PREFS);
    expect(parseNotificationPrefs(undefined)).toEqual(DEFAULT_NOTIFICATION_PREFS);
  });

  it("respecte les valeurs booléennes et ignore les autres", () => {
    const prefs = parseNotificationPrefs({
      inApp: false,
      email: "non",
      whatsapp: true,
      push: 0,
      unknown: true,
    });
    expect(prefs).toEqual({ inApp: false, email: true, whatsapp: true, push: true });
  });

  it("expose les 4 clés de canal", () => {
    expect([...NOTIFICATION_PREF_KEYS]).toEqual(["inApp", "email", "whatsapp", "push"]);
  });
});
