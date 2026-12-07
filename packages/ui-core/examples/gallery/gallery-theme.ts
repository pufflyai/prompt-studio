import eightBit from "base-themes/8-bit.json";
import windows98 from "base-themes/windows-98.json";
import { parseVsCodeColorTheme, resolveTheme, resolveThemeFromTokens } from "../../src/theme";

const presets = new Map([
  ["windows-98", resolveTheme(parseVsCodeColorTheme(windows98))],
  ["8-bit", resolveTheme(parseVsCodeColorTheme(eightBit))],
]);

interface GalleryTheme {
  id: string;
  mode: "light" | "dark";
  tokens?: Readonly<Record<string, string>>;
}

export const resolveGalleryTheme = ({ id, mode, tokens }: GalleryTheme) => {
  const preset = presets.get(id.replace(/^pstdio\.base-themes\.theme\./, ""));
  // The host's theme ID and CSS snapshot can arrive separately. Keep the preset's colors,
  // mode, and geometry together when its ID reaches a preview.
  return preset ?? resolveThemeFromTokens(mode, tokens);
};
