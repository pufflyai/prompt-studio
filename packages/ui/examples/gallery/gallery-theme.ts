import type { CanvasTheme } from "@pstdio/canvas";
import { createThemeTokens, type ThemeMode, type VsCodeColorTheme } from "pstdio-theme";
import { chartForestTheme } from "@/theme/custom/chart-theme.canvas-fixture";
import { canvasVsCodeThemes } from "@/theme/custom/vscode-theme.canvas-fixture";
import { defaultThemePreferences, type ThemePreferenceOption } from "@/utils/apply-theme-preference";
// Copies of the Prompt Studio Dev themes: `@pstdio/ui` may not depend on an extension package.
import eightBit from "./retro-themes/8-bit-color-theme.json";
import windows98 from "./retro-themes/windows-98-color-theme.json";

const bundledTheme = (id: string, title: string, mode: ThemeMode, theme: VsCodeColorTheme) =>
  ({ id, title, mode, tokens: createThemeTokens(mode, theme) }) satisfies ThemePreferenceOption;

/** The retro themes from Prompt Studio Dev, built from their shipped JSON exactly as the extension runtime does. */
export const retroThemes = [
  bundledTheme("windows-98", "Windows 98", "light", windows98 as VsCodeColorTheme),
  bundledTheme("8-bit", "8-bit", "dark", eightBit as VsCodeColorTheme),
];

/** A sans-serif interface with serif display and document typefaces and its own link color. */
export const documentSerifTheme = bundledTheme("document-serif", "Document serif", "light", {
  colors: { "textLink.foreground": "#8A3FFC" },
  pstdio: { uiCore: { displayFontFamily: ["Georgia", "serif"], documentFontFamily: ["Georgia", "serif"] } },
});

/** Larger document text with semibold headings, like the Scribble notebook showcase. */
export const documentSizesTheme = bundledTheme("document-sizes", "Document sizes", "light", {
  pstdio: {
    uiCore: {
      documentFontFamily: ["Georgia", "serif"],
      documentFontSize: 16,
      documentLineHeight: 1.75,
      documentHeading1Size: 30,
      documentHeading2Size: 22,
      documentHeading3Size: 18,
      documentHeadingWeight: 600,
    },
  },
});

/**
 * UI Canvas knows the built-in themes. For the imported palettes, the chart palette and the
 * bundled retro themes it may send only an id, so this project supplies their tokens.
 */
export const galleryThemes: readonly ThemePreferenceOption[] = [
  ...defaultThemePreferences,
  ...canvasVsCodeThemes,
  chartForestTheme,
  ...retroThemes,
  documentSerifTheme,
  documentSizesTheme,
];

// An installed retro theme reaches a frame as its contribution id, e.g. `pstdio.dev.theme.8-bit`.
const contributedTheme = /^pstdio\.dev\.theme\./;

/** The theme option for a frame's canvas theme. */
export const resolveGalleryTheme = (theme: CanvasTheme): ThemePreferenceOption => {
  // Keep a retro preset's colors, mode and geometry together, whichever way its id arrives.
  const retro = retroThemes.find((option) => option.id === theme.id.replace(contributedTheme, ""));
  if (retro) return retro;
  if (theme.tokens) return theme;
  return galleryThemes.find((option) => option.id === theme.id) ?? theme;
};
