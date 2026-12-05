import { defaultThemePreferences, psTheme, type ThemePreferenceOption } from "@pstdio/ui";
import type { FrameTheme } from "./layout";

const colorPaths = new Set(
  psTheme.tokens.allTokens.map(({ path }) => path.join(".")).filter((path) => path.startsWith("colors.")),
);
const variableName = (path: string) => `--chakra-${path.replaceAll(".", "-")}`;

const promptPalette = (mode: "light" | "dark") => {
  const { cssVarMap } = psTheme.tokens;
  const base = cssVarMap.get("base");
  const scoped = cssVarMap.get(`_${mode}`);

  // The token dictionary uses CSS variable references and token aliases for semantic colors.
  const resolveValue = (variable: string, visited: Set<string>): string | undefined => {
    if (visited.has(variable)) return;
    visited.add(variable);
    const value = scoped?.get(variable) || base?.get(variable);
    if (!value) return;
    const cssReference = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
    if (cssReference) return resolveValue(cssReference, visited);
    const tokenReference = /^\{([\w.-]+)\}$/.exec(value)?.[1];
    if (tokenReference) return resolveValue(variableName(tokenReference), visited);
    return value;
  };

  const tokens: Record<string, string> = {};
  for (const path of colorPaths) {
    const value = resolveValue(variableName(path), new Set());
    if (value) tokens[path] = value;
  }
  return tokens;
};

export const frameThemePreferences: readonly ThemePreferenceOption[] = defaultThemePreferences.map((theme) =>
  "tokens" in theme ? theme : { ...theme, tokens: promptPalette(theme.mode) },
);

export const frameThemes = (authored?: string) => [
  { id: "app", title: "Follow app" },
  ...frameThemePreferences.map(({ id, title }) => ({ id, title: title ?? id })),
  // A theme the project defines itself, such as an imported editor palette.
  ...(authored && !frameThemePreferences.some((theme) => theme.id === authored)
    ? [{ id: authored, title: authored }]
    : []),
];

export const resolveFrameTheme = (saved: FrameTheme | undefined, authored: string | undefined) =>
  saved ?? authored ?? "app";

// The frame receives the whole theme. For a theme only the project knows, it gets the id and the
// app's mode, and the project's decorator supplies the colors.
export const frameThemeOption = (id: FrameTheme, app: ThemePreferenceOption | undefined): ThemePreferenceOption => {
  const fallback = app ?? frameThemePreferences[0];
  if (id === "app" || (id === app?.id && app.tokens)) return fallback;
  return frameThemePreferences.find((theme) => theme.id === id) ?? { id, mode: fallback.mode };
};
