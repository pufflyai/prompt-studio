import type { FileIconThemeFont, FileIconThemePreferenceOption } from "pstdio-theme";

export {
  type FileIconThemeDefinition,
  type FileIconThemeFont,
  type FileIconThemePreferenceOption,
  type ResolvedFileIconGlyph,
  resolveFileIconGlyph,
} from "pstdio-theme";

export const defaultFileIconThemePreferences: FileIconThemePreferenceOption[] = [];

export const isFileIconThemePreference = (
  value: string | null,
  themes: readonly FileIconThemePreferenceOption[],
): value is string => typeof value === "string" && themes.some((theme) => theme.id === value);

const FONT_STYLE_ATTRIBUTE = "data-pstdio-file-icon-fonts";

const fontFaceRule = (font: FileIconThemeFont) => {
  const src = font.src
    .map((entry) => `url("${entry.url}")${entry.format ? ` format("${entry.format}")` : ""}`)
    .join(", ");
  return [
    "@font-face {",
    `  font-family: "${font.fontFamily}";`,
    `  src: ${src};`,
    `  font-weight: ${font.weight ?? "normal"};`,
    `  font-style: ${font.style ?? "normal"};`,
    "}",
  ].join("\n");
};

export const applyFileIconThemePreference = (
  themeId: string | null,
  themes: readonly FileIconThemePreferenceOption[],
) => {
  if (typeof document === "undefined") return;

  let style = document.querySelector<HTMLStyleElement>(`style[${FONT_STYLE_ATTRIBUTE}]`);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute(FONT_STYLE_ATTRIBUTE, "");
    document.head.appendChild(style);
  }

  const theme = themes.find((option) => option.id === themeId);
  style.textContent = (theme?.fonts ?? []).map(fontFaceRule).join("\n\n");
};
