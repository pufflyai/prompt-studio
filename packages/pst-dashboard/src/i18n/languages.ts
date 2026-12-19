export const DASHBOARD_LOCALES = {
  en: "English",
  es: "Español",
  fr: "Français",
  ja: "日本語",
  ko: "한국어",
  sv: "Svenska",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
} as const;

export type DashboardLocale = keyof typeof DASHBOARD_LOCALES;
export type DashboardLocalePreference = DashboardLocale | "system";

export const SUPPORTED_I18N_CODES = Object.keys(DASHBOARD_LOCALES) as DashboardLocale[];
export const isDashboardLocalePreference = (value: unknown): value is DashboardLocalePreference =>
  typeof value === "string" && (value === "system" || Object.hasOwn(DASHBOARD_LOCALES, value));

export const normalizeDashboardLocalePreference = (value: unknown): DashboardLocalePreference | undefined => {
  if (isDashboardLocalePreference(value)) return value;
  if (typeof value !== "string") return;
  try {
    const locale = new Intl.Locale(value);
    if (locale.language === "zh") return locale.maximize().script === "Hant" ? "zh-Hant" : "zh-Hans";
    if (isDashboardLocalePreference(locale.language)) return locale.language;
  } catch {
    // Invalid language tags cannot select a dashboard translation.
  }
};
