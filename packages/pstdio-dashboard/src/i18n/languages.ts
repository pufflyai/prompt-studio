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
