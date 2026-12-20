import { promptContrastThemes } from "../theme/custom/prompt-contrast";
import { themeGeometryTokens } from "../theme/geometry";

export type ThemePreference = string;
export type ThemePreferenceMode = "light" | "dark";
export type ThemePreferenceTokens = Record<string, string>;

export interface ThemePreferenceOption {
  id: ThemePreference;
  /** Historical choices supplied by the registering owner; discovery keeps one canonical option. */
  aliases?: readonly string[];
  title?: string;
  mode: ThemePreferenceMode;
  tokens?: ThemePreferenceTokens;
  monacoTheme?: unknown;
}

export const defaultThemePreferences = [
  { id: "pstdio-light", title: "Prompt Light", mode: "light" },
  { id: "pstdio-dark", title: "Prompt Dark", mode: "dark" },
  ...promptContrastThemes,
] satisfies ThemePreferenceOption[];

export const isThemePreference = (
  value: string | null,
  themePreferences: readonly ThemePreferenceOption[] = defaultThemePreferences,
): value is ThemePreference => typeof value === "string" && themePreferences.some((theme) => theme.id === value);

export const getThemePreferenceMode = (
  theme: ThemePreference,
  themePreferences: readonly ThemePreferenceOption[] = defaultThemePreferences,
) => themePreferences.find((preference) => preference.id === theme)?.mode ?? "light";

export const getThemePreferenceClassName = (theme: ThemePreference) => `theme-${theme}`;

export const getThemePreferenceClassNames = (
  theme: ThemePreference,
  mode: ThemePreferenceMode = getThemePreferenceMode(theme),
) => [mode, getThemePreferenceClassName(theme)];

const THEME_TOKEN_PATHS_ATTRIBUTE = "data-pstdio-theme-token-paths";

// Path dots become dashes, but a dot inside a token name (`spacing.3.5xl`, `spacing.0.5`) stays: Chakra
// declares those variables as `--chakra-spacing-3\.5xl`, the property `--chakra-spacing-3.5xl`.
const getThemePreferenceCssVariableName = (tokenPath: string) =>
  `--chakra-${tokenPath.replace(/\.(?!\d)|(?<!\d)\./g, "-")}`;

// Pressed and selected controls use `bg.active`. Its default is tuned for the default surface, so a
// theme that replaces the surface without its own pressed color can make pressed controls look
// unpressed. Mix the text color into the surface instead, at about the contrast the default themes
// use. Hover keeps its default: it must stay visible on every panel surface, not only this one.
const surfaceActiveColor = `color-mix(in srgb, var(${getThemePreferenceCssVariableName("colors.fg")}) 12%, var(${getThemePreferenceCssVariableName("colors.bg")}))`;

// A theme's shape settings (`uiCore.*`) become Chakra radius, font and spacing overrides, so they
// apply in the app and reach webviews as `--chakra-*` variables like every colour.
const resolveThemeTokens = (tokens: ThemePreferenceTokens) => ({
  ...(tokens["colors.bg"] ? { "colors.bg.active": surfaceActiveColor } : {}),
  ...themeGeometryTokens(tokens),
  ...tokens,
});

// Extension registration can publish a fresh list with the same active theme. Removing and
// restoring its inherited variables forces the whole workbench to resolve them again.
const applyThemeTokens = (el: HTMLElement, theme: ThemePreferenceOption) => {
  const tokens: ThemePreferenceTokens = theme.tokens ? resolveThemeTokens(theme.tokens) : {};
  const previous = el.getAttribute(THEME_TOKEN_PATHS_ATTRIBUTE) ?? "";
  for (const path of previous.split("\n")) {
    if (path && !Object.hasOwn(tokens, path)) el.style.removeProperty(getThemePreferenceCssVariableName(path));
  }
  for (const [path, value] of Object.entries(tokens)) {
    const name = getThemePreferenceCssVariableName(path);
    if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
  }
  const paths = Object.keys(tokens).join("\n");
  if (paths !== previous) el.setAttribute(THEME_TOKEN_PATHS_ATTRIBUTE, paths);
};

export const applyThemePreferenceToElement = (
  el: HTMLElement,
  theme: ThemePreference,
  themePreferences: readonly ThemePreferenceOption[] = defaultThemePreferences,
) => {
  const preference = themePreferences.find((option) => option.id === theme) ?? { id: theme, mode: "light" };
  const mode = getThemePreferenceMode(theme, themePreferences);
  const previousTheme = el.getAttribute("data-theme");
  const otherMode = mode === "dark" ? "light" : "dark";
  if (previousTheme && previousTheme !== theme) el.classList.remove(getThemePreferenceClassName(previousTheme));
  if (el.classList.contains(otherMode)) el.classList.remove(otherMode);
  for (const name of getThemePreferenceClassNames(theme, mode)) {
    if (!el.classList.contains(name)) el.classList.add(name);
  }
  if (previousTheme !== theme) el.setAttribute("data-theme", theme);
  if (el.getAttribute("data-color-mode") !== mode) el.setAttribute("data-color-mode", mode);
  if (el.style.colorScheme !== mode) el.style.colorScheme = mode;
  applyThemeTokens(el, preference);
};

export const applyThemePreference = (
  theme: ThemePreference,
  themePreferences: readonly ThemePreferenceOption[] = defaultThemePreferences,
) => {
  if (typeof document === "undefined") return;
  for (const element of [document.documentElement, document.body]) {
    if (element) applyThemePreferenceToElement(element, theme, themePreferences);
  }
};
