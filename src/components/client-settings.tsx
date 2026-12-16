"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Languages,
  LifeBuoy,
  LogOut,
  Mail,
  MessageCircle,
  Monitor,
  Moon,
  Palette,
  SlidersHorizontal,
  Smartphone,
  Sun,
  User,
  X,
} from "lucide-react";
import { api, RequestError } from "@/lib/api-client";
import { Alert, Spinner, cn } from "@/components/ui";
import { APP_LANGS, translate, type AppLang } from "@/lib/i18n";
import {
  DEFAULT_NOTIFICATION_PREFS,
  type NotificationPrefs,
} from "@/lib/notification-prefs";

export type ThemeMode = "dark" | "light" | "system";

interface MeResponse {
  user: {
    email: string;
    full_name: string | null;
    phone: string | null;
    kyc_status: string;
  };
  profile: {
    city: string | null;
    address: string | null;
    date_of_birth: string | null;
    preferred_language: AppLang;
    preferred_currency: string;
  } | null;
  notificationPrefs?: NotificationPrefs;
}

export interface ClientSettingsProps {
  open: boolean;
  onClose: () => void;
  lang: AppLang;
  onLangChange: (lang: AppLang) => void;
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  onProfileUpdated?: () => void;
  onLogout: () => void;
}

type SectionId = "profile" | "preferences" | "appearance" | "language" | "notifications";

const SECTIONS: {
  id: SectionId;
  icon: typeof User;
  labelKey: string;
  descKey: string;
}[] = [
  { id: "profile", icon: User, labelKey: "settings.tab.profile", descKey: "settings.desc.profile" },
  {
    id: "preferences",
    icon: SlidersHorizontal,
    labelKey: "settings.tab.preferences",
    descKey: "settings.desc.preferences",
  },
  {
    id: "appearance",
    icon: Palette,
    labelKey: "settings.tab.appearance",
    descKey: "settings.desc.appearance",
  },
  {
    id: "language",
    icon: Languages,
    labelKey: "settings.tab.language",
    descKey: "settings.desc.language",
  },
  {
    id: "notifications",
    icon: Bell,
    labelKey: "settings.notifications.title",
    descKey: "settings.desc.notifications",
  },
];

const THEMES: { id: ThemeMode; icon: typeof Sun; labelKey: string; descKey: string }[] = [
  { id: "dark", icon: Moon, labelKey: "settings.appearance.dark", descKey: "settings.appearance.darkDesc" },
  { id: "light", icon: Sun, labelKey: "settings.appearance.light", descKey: "settings.appearance.lightDesc" },
  { id: "system", icon: Monitor, labelKey: "settings.appearance.system", descKey: "settings.appearance.systemDesc" },
];

const NOTIFICATION_ITEMS: {
  key: keyof NotificationPrefs;
  icon: typeof Bell;
  labelKey: string;
  descKey: string;
}[] = [
  {
    key: "inApp",
    icon: Bell,
    labelKey: "settings.notifications.inApp",
    descKey: "settings.notifications.inAppDesc",
  },
  {
    key: "email",
    icon: Mail,
    labelKey: "settings.notifications.email",
    descKey: "settings.notifications.emailDesc",
  },
  {
    key: "whatsapp",
    icon: MessageCircle,
    labelKey: "settings.notifications.whatsapp",
    descKey: "settings.notifications.whatsappDesc",
  },
  {
    key: "push",
    icon: Smartphone,
    labelKey: "settings.notifications.push",
    descKey: "settings.notifications.pushDesc",
  },
];

/**
 * Fenêtre « Paramètres » côté client : liste d'options à chevrons
 * (Profil, Préférences, Mode, Langues, Notifications) qui ouvrent chacune
 * leur panneau de réglage dans la même fenêtre.
 * Ouverte depuis l'avatar de la topbar et l'onglet « Vous » de la barre basse.
 */
export function ClientSettings({
  open,
  onClose,
  lang,
  onLangChange,
  themeMode,
  onThemeModeChange,
  onProfileUpdated,
  onLogout,
}: ClientSettingsProps) {
  const t = (key: string) => translate(lang, key);
  const [section, setSection] = useState<SectionId | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState<"profile" | "preferences" | "language" | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>({
    ...DEFAULT_NOTIFICATION_PREFS,
  });
  const [notifBusy, setNotifBusy] = useState(false);

  const [profileForm, setProfileForm] = useState({ fullName: "", phone: "" });
  const [prefForm, setPrefForm] = useState({
    city: "",
    address: "",
    dateOfBirth: "",
    preferredCurrency: "RWF",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const m = await api.get<MeResponse>("/api/me");
      setMe(m);
      setProfileForm({ fullName: m.user.full_name ?? "", phone: m.user.phone ?? "" });
      setPrefForm({
        city: m.profile?.city ?? "",
        address: m.profile?.address ?? "",
        dateOfBirth: m.profile?.date_of_birth ?? "",
        preferredCurrency: m.profile?.preferred_currency ?? "RWF",
      });
      setNotifPrefs({ ...DEFAULT_NOTIFICATION_PREFS, ...(m.notificationPrefs ?? {}) });
    } catch (e) {
      setError(e instanceof RequestError ? e.message : translate(lang, "settings.error"));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    if (!open) return;
    setSection(null);
    setSaved(false);
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (section) setSection(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose, section]);

  if (!open) return null;

  function flashSaved() {
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2500);
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setBusy("profile");
    setError(null);
    try {
      await api.patch("/api/me", {
        fullName: profileForm.fullName,
        phone: profileForm.phone,
      });
      setMe((prev) =>
        prev
          ? {
              ...prev,
              user: {
                ...prev.user,
                full_name: profileForm.fullName,
                phone: profileForm.phone,
              },
            }
          : prev,
      );
      onProfileUpdated?.();
      flashSaved();
    } catch (err) {
      setError(err instanceof RequestError ? err.message : t("settings.error"));
    } finally {
      setBusy(null);
    }
  }

  async function savePreferences(e: React.FormEvent) {
    e.preventDefault();
    setBusy("preferences");
    setError(null);
    try {
      await api.patch("/api/me", {
        city: prefForm.city,
        address: prefForm.address,
        dateOfBirth: prefForm.dateOfBirth || "",
        preferredCurrency: prefForm.preferredCurrency,
      });
      setMe((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                city: prefForm.city,
                address: prefForm.address,
                date_of_birth: prefForm.dateOfBirth || null,
                preferred_language: prev.profile?.preferred_language ?? lang,
                preferred_currency: prefForm.preferredCurrency,
              },
            }
          : prev,
      );
      flashSaved();
    } catch (err) {
      setError(err instanceof RequestError ? err.message : t("settings.error"));
    } finally {
      setBusy(null);
    }
  }

  async function chooseLanguage(code: AppLang) {
    if (code === lang || busy) return;
    setBusy("language");
    setError(null);
    try {
      await api.patch("/api/me", { preferredLanguage: code });
      onLangChange(code);
      flashSaved();
    } catch (err) {
      setError(err instanceof RequestError ? err.message : t("settings.error"));
    } finally {
      setBusy(null);
    }
  }

  async function toggleNotification(key: keyof NotificationPrefs) {
    if (notifBusy) return;
    const previous = notifPrefs;
    const next = { ...notifPrefs, [key]: !notifPrefs[key] };
    setNotifPrefs(next);
    setNotifBusy(true);
    setError(null);
    try {
      await api.patch("/api/me", { notificationPrefs: next });
      flashSaved();
    } catch (err) {
      setNotifPrefs(previous);
      setError(err instanceof RequestError ? err.message : t("settings.error"));
    } finally {
      setNotifBusy(false);
    }
  }

  const sectionMeta = section ? SECTIONS.find((s) => s.id === section) : null;
  const kycLabel =
    me?.user.kyc_status === "APPROVED"
      ? t("settings.profile.kycApproved")
      : me?.user.kyc_status === "PENDING"
        ? t("settings.profile.kycPending")
        : t("settings.profile.kycOther");

  return (
    <div
      className="fixed inset-0 z-[60] flex items-stretch justify-center bg-navy-950/70 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("settings.title")}
        className="card flex h-[100dvh] w-full max-w-xl flex-col overflow-hidden rounded-none sm:h-auto sm:max-h-[85vh] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {section === null ? (
          <>
            {/* En-tête : liste des réglages */}
            <div className="flex items-start justify-between gap-3 px-5 py-4">
              <div>
                <h2 className="text-lg font-black text-slate-50">{t("settings.title")}</h2>
                <p className="mt-0.5 text-xs text-slate-400">{t("settings.subtitle")}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t("settings.close")}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
              <div className="space-y-0.5">
                {SECTIONS.map(({ id, icon: Icon, labelKey, descKey }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setSection(id);
                      setError(null);
                      setSaved(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-slate-800/60"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-accent-400">
                      <Icon size={18} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-100">
                        {t(labelKey)}
                      </span>
                      <span className="block truncate text-xs text-slate-400">
                        {t(descKey)}
                      </span>
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-slate-500" aria-hidden />
                  </button>
                ))}
              </div>

              {saved && (
                <div className="mt-3 px-2">
                  <Alert kind="success">{t("settings.saved")}</Alert>
                </div>
              )}
              {error && (
                <div className="mt-3 px-2">
                  <Alert kind="error">{error}</Alert>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            {/* En-tête : panneau de réglage */}
            <div className="flex items-center gap-1 border-b border-slate-800 px-3 py-2.5">
              <button
                type="button"
                onClick={() => {
                  setSection(null);
                  setError(null);
                  setSaved(false);
                }}
                aria-label={t("settings.back")}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <ChevronLeft size={18} />
              </button>
              <h2 className="flex-1 text-base font-black text-slate-50">
                {t(sectionMeta?.labelKey ?? "settings.title")}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label={t("settings.close")}
                className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              {saved && (
                <div className="mb-4">
                  <Alert kind="success">{t("settings.saved")}</Alert>
                </div>
              )}
              {error && (
                <div className="mb-4">
                  <Alert kind="error">{error}</Alert>
                </div>
              )}

              {loading && !me ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
                  <Spinner className="h-4 w-4" />
                  {t("settings.loading")}
                </div>
              ) : !me ? null : (
                <>
                  {/* ===== Profil ===== */}
                  {section === "profile" && (
                    <form onSubmit={saveProfile} className="space-y-4">
                      <h3 className="text-sm font-bold text-slate-50">
                        {t("settings.profile.identity")}
                      </h3>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="label" htmlFor="settings-fullname">
                            {t("settings.profile.fullName")}
                          </label>
                          <input
                            id="settings-fullname"
                            className="input"
                            value={profileForm.fullName}
                            onChange={(e) =>
                              setProfileForm({ ...profileForm, fullName: e.target.value })
                            }
                          />
                        </div>
                        <div>
                          <label className="label" htmlFor="settings-phone">
                            {t("settings.profile.phone")}
                          </label>
                          <input
                            id="settings-phone"
                            className="input"
                            value={profileForm.phone}
                            onChange={(e) =>
                              setProfileForm({ ...profileForm, phone: e.target.value })
                            }
                          />
                        </div>
                      </div>
                      <div>
                        <label className="label" htmlFor="settings-email">
                          {t("settings.profile.email")}
                        </label>
                        <input
                          id="settings-email"
                          className="input opacity-70"
                          value={me.user.email}
                          readOnly
                          disabled
                        />
                      </div>
                      <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/40 px-3.5 py-2.5">
                        <span className="text-xs text-slate-400">
                          {t("settings.profile.kyc")}
                        </span>
                        <span
                          className={cn(
                            "text-xs font-bold",
                            me.user.kyc_status === "APPROVED"
                              ? "text-emerald-500"
                              : me.user.kyc_status === "PENDING"
                                ? "text-orange-500"
                                : "text-slate-400",
                          )}
                        >
                          {kycLabel}
                        </span>
                      </div>
                      <button type="submit" disabled={busy === "profile"} className="btn-primary">
                        {busy === "profile" && <Spinner className="h-4 w-4 text-white" />}
                        {t("settings.profile.save")}
                      </button>
                    </form>
                  )}

                  {/* ===== Préférences ===== */}
                  {section === "preferences" && (
                    <form onSubmit={savePreferences} className="space-y-4">
                      <h3 className="text-sm font-bold text-slate-50">
                        {t("settings.preferences.title")}
                      </h3>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <label className="label" htmlFor="settings-city">
                            {t("settings.preferences.city")}
                          </label>
                          <input
                            id="settings-city"
                            className="input"
                            value={prefForm.city}
                            onChange={(e) => setPrefForm({ ...prefForm, city: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="label" htmlFor="settings-address">
                            {t("settings.preferences.address")}
                          </label>
                          <input
                            id="settings-address"
                            className="input"
                            value={prefForm.address}
                            onChange={(e) => setPrefForm({ ...prefForm, address: e.target.value })}
                          />
                        </div>
                        <div>
                          <label className="label" htmlFor="settings-dob">
                            {t("settings.preferences.dob")}
                          </label>
                          <input
                            id="settings-dob"
                            type="date"
                            className="input"
                            value={prefForm.dateOfBirth}
                            onChange={(e) =>
                              setPrefForm({ ...prefForm, dateOfBirth: e.target.value })
                            }
                          />
                        </div>
                        <div>
                          <label className="label" htmlFor="settings-currency">
                            {t("settings.preferences.currency")}
                          </label>
                          <select
                            id="settings-currency"
                            className="input"
                            value={prefForm.preferredCurrency}
                            onChange={(e) =>
                              setPrefForm({ ...prefForm, preferredCurrency: e.target.value })
                            }
                          >
                            <option value="RWF">RWF</option>
                            <option value="USD">USD</option>
                            <option value="EUR">EUR</option>
                          </select>
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={busy === "preferences"}
                        className="btn-primary"
                      >
                        {busy === "preferences" && <Spinner className="h-4 w-4 text-white" />}
                        {t("settings.preferences.save")}
                      </button>
                    </form>
                  )}

                  {/* ===== Mode (thèmes) ===== */}
                  {section === "appearance" && (
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-sm font-bold text-slate-50">
                          {t("settings.appearance.title")}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {t("settings.appearance.desc")}
                        </p>
                      </div>
                      <div className="grid gap-2">
                        {THEMES.map(({ id, icon: Icon, labelKey, descKey }) => {
                          const active = themeMode === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onThemeModeChange(id)}
                              aria-pressed={active}
                              className={cn(
                                "flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition",
                                active
                                  ? "border-accent-500 bg-accent-500/10"
                                  : "border-slate-800 hover:bg-slate-800/60",
                              )}
                            >
                              <Icon
                                size={20}
                                className={active ? "text-accent-400" : "text-slate-400"}
                                aria-hidden
                              />
                              <span className="flex-1">
                                <span className="block text-sm font-semibold text-slate-200">
                                  {t(labelKey)}
                                </span>
                                <span className="block text-xs text-slate-400">
                                  {t(descKey)}
                                </span>
                              </span>
                              {active && <Check size={16} className="text-accent-400" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* ===== Langues ===== */}
                  {section === "language" && (
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-sm font-bold text-slate-50">
                          {t("settings.language.title")}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {t("settings.language.desc")}
                        </p>
                      </div>
                      <div className="grid gap-2">
                        {APP_LANGS.map(({ code, label }) => {
                          const active = lang === code;
                          return (
                            <button
                              key={code}
                              type="button"
                              onClick={() => void chooseLanguage(code)}
                              disabled={busy === "language"}
                              aria-pressed={active}
                              className={cn(
                                "flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition",
                                active
                                  ? "border-accent-500 bg-accent-500/10"
                                  : "border-slate-800 hover:bg-slate-800/60",
                              )}
                            >
                              <Languages
                                size={18}
                                className={active ? "text-accent-400" : "text-slate-400"}
                                aria-hidden
                              />
                              <span className="flex-1 text-sm font-semibold text-slate-200">
                                {label}
                              </span>
                              {busy === "language" && active && <Spinner className="h-4 w-4" />}
                              {active && busy !== "language" && (
                                <Check size={16} className="text-accent-400" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* ===== Notifications ===== */}
                  {section === "notifications" && (
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-sm font-bold text-slate-50">
                          {t("settings.notifications.title")}
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {t("settings.notifications.desc")}
                        </p>
                      </div>
                      <div className="space-y-2">
                        {NOTIFICATION_ITEMS.map(({ key, icon: Icon, labelKey, descKey }) => {
                          const on = notifPrefs[key];
                          return (
                            <div
                              key={key}
                              className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 px-4 py-3"
                            >
                              <div className="flex min-w-0 items-start gap-3">
                                <Icon
                                  size={18}
                                  className={cn(
                                    "mt-0.5 shrink-0",
                                    on ? "text-accent-400" : "text-slate-500",
                                  )}
                                  aria-hidden
                                />
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-100">
                                    {t(labelKey)}
                                  </p>
                                  <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                                    {t(descKey)}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={on}
                                aria-label={t(labelKey)}
                                disabled={notifBusy}
                                onClick={() => void toggleNotification(key)}
                                className={cn(
                                  "relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition",
                                  on ? "bg-accent-500" : "bg-slate-600",
                                )}
                              >
                                <span
                                  className={cn(
                                    "inline-block h-5 w-5 transform rounded-full bg-white shadow transition",
                                    on ? "translate-x-5" : "translate-x-0.5",
                                  )}
                                />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      {notifBusy && (
                        <p className="flex items-center gap-2 text-xs text-slate-400">
                          <Spinner className="h-3.5 w-3.5" />
                          {t("settings.saving")}
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {/* Pied : assistance + déconnexion */}
        <div className="flex items-center justify-between gap-2 border-t border-slate-800 px-5 py-3">
          <Link
            href="/support"
            onClick={onClose}
            className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-accent-400"
          >
            <LifeBuoy size={14} aria-hidden /> {t("settings.assistance")}
          </Link>
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1.5 text-xs font-medium text-red-400 hover:text-red-300"
          >
            <LogOut size={14} aria-hidden /> {t("settings.logout")}
          </button>
        </div>
      </div>
    </div>
  );
}
