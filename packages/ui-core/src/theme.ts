import {
  createThemeTokens,
  inferThemeMode,
  type ThemeMode,
  type UiCoreGeometry,
  uiCoreGeometryFromTokens,
  type VsCodeColorTheme,
} from "pstdio-theme";
import { geometryVariables } from "./geometry";

export type { UiCoreGeometry } from "pstdio-theme";
export {
  contrast,
  createMonacoTheme,
  createThemeTokens,
  inferThemeMode,
  luminance,
  type MonacoThemeData,
  parseVsCodeColorTheme,
  type ThemeMode,
  type VsCodeColorTheme,
} from "pstdio-theme";

export type UiCoreTheme = VsCodeColorTheme;

const resolveControlColors = (tokens: Readonly<Record<string, string>>) => ({
  "--pstdio-input-background":
    tokens["colors.bg.input"] ?? tokens["colors.vscode.input.background"] ?? tokens["colors.bg"],
  "--pstdio-input-foreground":
    tokens["colors.fg.input"] ?? tokens["colors.vscode.input.foreground"] ?? tokens["colors.fg"],
  "--pstdio-input-disabled": tokens["colors.bg.input.disabled"] ?? tokens["colors.bg.muted"],
  "--pstdio-input-edge-light": tokens["colors.border.input.light"] ?? tokens["colors.bg.elevated"],
  "--pstdio-input-edge-dark": tokens["colors.border.input.dark"] ?? tokens["colors.border"],
  "--pstdio-bevel-light": tokens["colors.border.bevel.light"] ?? tokens["colors.bg.elevated"],
  "--pstdio-bevel-dark": tokens["colors.border.bevel.dark"] ?? tokens["colors.border"],
  "--pstdio-alert-background": tokens["colors.bg.alert"] ?? tokens["colors.bg"],
  "--pstdio-alert-foreground": tokens["colors.fg.alert"] ?? tokens["colors.fg"],
  "--pstdio-alert-title-background": tokens["colors.bg.alert.title"] ?? tokens["colors.bg.accent-primary.default"],
  "--pstdio-alert-title-foreground": tokens["colors.fg.alert.title"] ?? tokens["colors.fg.button.primary.default"],
  "--pstdio-scrollbar-beveled-track": tokens["colors.bg.scrollbar.track"] ?? tokens["colors.bg.muted"],
  "--pstdio-scrollbar-beveled-control": tokens["colors.bg.scrollbar.thumb"] ?? tokens["colors.bg"],
});

export const resolveTheme = (theme: UiCoreTheme = {}, preferredMode?: ThemeMode) => {
  const mode = inferThemeMode(theme, preferredMode);
  const tokens = createThemeTokens(mode, theme);
  const editorBackground = tokens["colors.vscode.editor.background"] ?? tokens["colors.bg"];
  const panelBackground =
    tokens["colors.bg.panel"] === editorBackground ? tokens["colors.bg.subtle"] : tokens["colors.bg.panel"];
  return {
    mode,
    tokens,
    variables: {
      "--ui-background": tokens["colors.bg"],
      "--ui-foreground": tokens["colors.fg"],
      "--ui-muted": tokens["colors.bg.muted"],
      "--ui-muted-foreground": tokens["colors.fg.muted"],
      "--ui-border": tokens["colors.border"],
      "--ui-input": tokens["colors.border"],
      ...resolveControlColors(tokens),
      "--ui-primary": tokens["colors.bg.button.primary.default"],
      "--ui-primary-foreground": tokens["colors.fg.button.primary.default"],
      "--ui-destructive": tokens["colors.fg.error"],
      "--ui-ring": tokens["colors.border.accent"],
      "--ui-ring-border": tokens["colors.border.accent"],
      "--pstdio-tab-background": tokens["colors.bg.tab"] ?? tokens["colors.bg.subtle"],
      "--pstdio-tab-hover": tokens["colors.bg.tab.hover"] ?? tokens["colors.bg.hover"],
      "--pstdio-tab-selected": tokens["colors.bg.tab.selected"] ?? tokens["colors.bg.muted"],
      "--pstdio-tab-foreground": tokens["colors.fg.tab"] ?? tokens["colors.fg.muted"],
      "--pstdio-tab-selected-foreground": tokens["colors.fg.tab.selected"] ?? tokens["colors.fg"],
      "--pstdio-tab-edge-light": tokens["colors.border.tab.light"] ?? tokens["colors.bg.elevated"],
      "--pstdio-tab-edge-dark": tokens["colors.border.tab.dark"] ?? tokens["colors.border"],
      "--pstdio-editor-foreground": tokens["colors.vscode.editor.foreground"] ?? tokens["colors.fg"],
      "--pstdio-editor-background": editorBackground,
      "--pstdio-panel-background": panelBackground,
      "--pstdio-sidebar-background": tokens["colors.vscode.sideBar.background"] ?? tokens["colors.bg.subtle"],
      "--pstdio-surface-subtle": tokens["colors.bg.subtle"],
      "--pstdio-surface-elevated": tokens["colors.bg.elevated"],
      "--pstdio-surface-selected": tokens["colors.bg.active"],
      "--pstdio-fg-disabled": tokens["colors.fg.subtle"],
      "--pstdio-drop": tokens["colors.bg.drop"] ?? tokens["colors.bg.accent-primary.default"],
      "--pstdio-drop-muted": tokens["colors.bg.drop.muted"] ?? tokens["colors.fg.muted"],
      "--pstdio-fg-info": tokens["colors.fg.info"],
      "--pstdio-fg-success": tokens["colors.fg.success"],
      "--pstdio-fg-warning": tokens["colors.fg.warning"],
      "--pstdio-fg-error": tokens["colors.fg.error"],
      "--pstdio-fg-review": tokens["colors.fg.review"],
      "--pstdio-bg-info": tokens["colors.bg.info"],
      "--pstdio-bg-success": tokens["colors.bg.success"],
      "--pstdio-bg-warning": tokens["colors.bg.warning"],
      "--pstdio-bg-error": tokens["colors.bg.error"],
      "--pstdio-border-subtle": tokens["colors.border.subtle"],
      "--pstdio-surface-hover": tokens["colors.bg.hover"],
      "--pstdio-menu-background": tokens["colors.bg.menu-item.default"],
      "--pstdio-menu-foreground": tokens["colors.fg.menu-item.default"],
      "--pstdio-menu-highlight": tokens["colors.bg.menu-item.focus"],
      "--pstdio-menu-highlight-foreground": tokens["colors.fg.menu-item.focus"],
      ...Object.fromEntries(
        Object.entries(tokens)
          .filter(([name]) => name.startsWith("colors.vis."))
          .map(([name, value]) => [`--pstdio-${name.slice("colors.".length).replaceAll(".", "-")}`, value]),
      ),
      ...geometryVariables(theme.pstdio?.uiCore),
    },
  };
};

export const resolveThemeFromTokens = (
  mode: ThemeMode,
  tokens: Readonly<Record<string, string>> = {},
  geometryDefaults?: UiCoreGeometry,
) => {
  const colors: Record<string, string> = {};
  const roles: Record<string, string> = {};
  const vscodePrefix = "colors.vscode.";
  const rolePrefix = "colors.";

  for (const [name, value] of Object.entries(tokens)) {
    if (!/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) continue;
    if (name.startsWith(vscodePrefix)) colors[name.slice(vscodePrefix.length)] = value;
    else if (name.startsWith(rolePrefix)) roles[name.slice(rolePrefix.length)] = value;
  }

  return resolveTheme(
    { colors, pstdio: { colors: roles, uiCore: { ...geometryDefaults, ...uiCoreGeometryFromTokens(tokens) } } },
    mode,
  );
};

export type ResolvedTheme = ReturnType<typeof resolveTheme>;
export type ThemeAppearance = Pick<ResolvedTheme, "mode" | "variables">;
