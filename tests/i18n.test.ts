import { describe, it, expect } from "vitest";
import { APP_LANGS, availableKeys, isAppLang, translate } from "@/lib/i18n";

describe("traductions de l'enveloppe client", () => {
  it("propose les 3 langues supportées par le profil", () => {
    expect(APP_LANGS.map((l) => l.code)).toEqual(["fr", "en", "sw"]);
    expect(isAppLang("fr")).toBe(true);
    expect(isAppLang("de")).toBe(false);
  });

  it("toutes les langues ont exactement les mêmes clés", () => {
    const reference = availableKeys("fr").sort();
    for (const { code } of APP_LANGS) {
      expect(availableKeys(code).sort()).toEqual(reference);
    }
  });

  it("chaque traduction est non vide et diffère de la clé", () => {
    for (const { code } of APP_LANGS) {
      for (const key of availableKeys(code)) {
        expect(translate(code, key).length).toBeGreaterThan(0);
        expect(translate(code, key)).not.toBe(key);
      }
    }
  });

  it("se replie sur la clé pour une clé inconnue", () => {
    expect(translate("en", "cle.inconnue")).toBe("cle.inconnue");
  });
});
