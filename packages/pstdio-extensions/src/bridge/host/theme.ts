import type { ThemePreference } from "../contract";

export const collectChakraThemeVariables = (root?: HTMLElement | null) => {
  if (typeof document === "undefined") return {};

  const computed = getComputedStyle(root ?? document.documentElement);
  const variables: Record<string, string> = {};
  const length = computed.length;
  for (let index = 0; index < length; index += 1) {
    const name = computed.item(index);
    if (name.startsWith("--chakra-")) {
      variables[name] = computed.getPropertyValue(name).trim();
    }
  }
  return variables;
};

/** Rules whose container query reads a theme flag, such as `@container style(--chakra-uiCore-tabStyle: beveled)`. */
const isThemeStyleRule = (rule: CSSRule) =>
  "conditionText" in rule &&
  typeof rule.conditionText === "string" &&
  /style\(\s*--chakra-(uiCore|pstdio)-/.test(rule.conditionText);

/** A statement such as `@layer reset, base, tokens, recipes;` that fixes the order of layers. */
const isLayerOrderRule = (rule: CSSRule) => "nameList" in rule && !("cssRules" in rule);

/**
 * Theme rules, each kept inside its enclosing `@layer`, `@media` or `@supports` rule: Chakra puts global
 * CSS in `@layer base`, and without that layer a copied rule would beat the webview's own recipes.
 */
const collectRules = (rules: CSSRuleList, out: string[]) => {
  for (const rule of Array.from(rules)) {
    if (isThemeStyleRule(rule)) {
      out.push(rule.cssText);
    } else if ("cssRules" in rule && !("selectorText" in rule)) {
      const inner: string[] = [];
      collectRules((rule as CSSGroupingRule).cssRules, inner);
      if (inner.length === 0) continue;
      const prelude = rule.cssText.slice(0, rule.cssText.indexOf("{")).trim();
      out.push(`${prelude} {\n${inner.join("\n")}\n}`);
    }
  }
};

/**
 * The host's theme-driven control styles as CSS text. Webviews get these with the theme variables, so a
 * theme's bevels, selection and scrollbars reach every view whichever `@pstdio/ui` version it was built with.
 */
export const collectThemeStyleRules = (doc?: Document) => {
  const target = doc ?? (typeof document === "undefined" ? undefined : document);
  if (!target) return "";
  const out: string[] = [];
  const layerOrder: string[] = [];
  for (const sheet of Array.from(target.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) if (isLayerOrderRule(rule)) layerOrder.push(rule.cssText);
      collectRules(sheet.cssRules, out);
    } catch {
      // Cross-origin sheets cannot be read; theme rules come from the app's own sheets.
    }
  }
  if (out.length === 0) return "";
  // A webview gets these rules before its own styles load, and layer order is fixed by the first time a
  // name appears. Leading with the host's order statement (Chakra's `@layer reset, base, tokens, recipes;`)
  // keeps `base` after `reset`, as it is in the host.
  return [...new Set(layerOrder), ...out].join("\n");
};

export const resolveActiveTheme = (fallback: ThemePreference, root?: HTMLElement | null): ThemePreference => {
  if (typeof document === "undefined") return fallback;
  const target = root ?? document.documentElement;
  const value = target.getAttribute("data-theme");
  if (value === "dark" || value === "light") return value;

  const colorMode = target.getAttribute("data-color-mode");
  return colorMode === "dark" || colorMode === "light" ? colorMode : fallback;
};

export const postThemeToFrame = (
  iframe: HTMLIFrameElement | null,
  theme: ThemePreference,
  variables: Record<string, string>,
) => {
  iframe?.contentWindow?.postMessage({ type: "pstdio.theme", theme, variables }, "*");
};

/** The theme fields of a webview's init message. */
export const frameThemeInit = (preference: ThemePreference, root?: HTMLElement | null) => ({
  theme: resolveActiveTheme(preference, root),
  themeVariables: collectChakraThemeVariables(root),
  themeStyles: collectThemeStyleRules(),
});
