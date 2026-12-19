export const uiCoreLengths = [
  "spacing",
  "radius",
  "buttonRadius",
  "borderWidth",
  "focusWidth",
  "controlPadding",
  "panelPadding",
  "fontSize",
  "titleSize",
  "headingSize",
  "subtitleSize",
  "labelSize",
  "captionSize",
  "iconSize",
  "iconStrokeWidth",
  "controlHeight",
  "scrollbarSize",
  "scrollbarInset",
  "fullRadius",
  "pillRadius",
  "avatarRadius",
  "tabBorderWidth",
  "tabRadius",
  "tabGap",
  "tabPadding",
  "tabSelectedRise",
] as const;

const numericSettings = [
  ...uiCoreLengths,
  "documentFontSize",
  "documentH1Size",
  "documentH2Size",
  "documentH3Size",
  "documentLineHeight",
  "documentHeadingWeight",
] as const;
type NumericSetting = (typeof numericSettings)[number];

const validNumber = (name: NumericSetting, value: unknown): value is number => {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (name === "documentHeadingWeight") return value >= 1 && value <= 1000;
  return name.startsWith("document") ? value > 0 : value >= 0;
};

export type UiCoreGeometry = Partial<Record<NumericSetting, number>> & {
  /** Measurements are in CSS pixels. Supported button border styles are solid and outset. */
  buttonBorderStyle?: string;
  inputBorderStyle?: "solid" | "inset";
  alertStyle?: "plain" | "framed";
  scrollbarStyle?: "overlay" | "beveled";
  /** Interface text. Headings, labels, display and document text follow it unless set separately. */
  fontFamily?: readonly string[];
  monoFontFamily?: readonly string[];
  /** Large display text, such as hero titles. */
  displayFontFamily?: readonly string[];
  /** Long-form document text, such as the rich text editor. */
  documentFontFamily?: readonly string[];
  tabStyle?: "flat" | "beveled";
  /** `inverted` paints selected rows in `bg.selected` with `fg.selected` text, like classic desktops. */
  selectionStyle?: "tint" | "inverted";
  /** `dotted` marks keyboard focus with a dotted rectangle instead of an accent ring. */
  focusStyle?: "ring" | "dotted";
};

const prefix = "uiCore.";
/** Named styles a theme can pick, with the values each accepts. */
const styleOptions = {
  buttonBorderStyle: ["solid", "outset"],
  inputBorderStyle: ["solid", "inset"],
  tabStyle: ["flat", "beveled"],
  alertStyle: ["plain", "framed"],
  scrollbarStyle: ["overlay", "beveled"],
  selectionStyle: ["tint", "inverted"],
  focusStyle: ["ring", "dotted"],
} as const;
type StyleName = keyof typeof styleOptions;
const styleNames = Object.keys(styleOptions) as StyleName[];
const isStyle = (name: StyleName, value: unknown): value is string =>
  (styleOptions[name] as readonly unknown[]).includes(value);
const fontFamilies = ["fontFamily", "monoFontFamily", "displayFontFamily", "documentFontFamily"] as const;
const genericFonts = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "system-ui",
  "ui-serif",
  "ui-sans-serif",
  "ui-monospace",
  "ui-rounded",
  "cursive",
  "fantasy",
  "math",
  "emoji",
  "fangsong",
]);

const isFontStack = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((name) => typeof name === "string" && /^[\p{L}\p{M}\p{N}_-]+(?: [\p{L}\p{M}\p{N}_-]+)*$/u.test(name));

export const uiCoreFontStack = (value: unknown) =>
  isFontStack(value)
    ? value.map((name) => (genericFonts.has(name.toLowerCase()) ? name.toLowerCase() : `"${name}"`)).join(", ")
    : undefined;

export const uiCoreGeometryTokens = (geometry?: UiCoreGeometry) => {
  const tokens: Record<string, string> = {};
  for (const name of numericSettings) {
    const value = geometry?.[name];
    if (validNumber(name, value)) tokens[prefix + name] = String(value);
  }
  for (const name of styleNames) {
    const value = geometry?.[name];
    if (isStyle(name, value)) tokens[prefix + name] = value;
  }
  for (const name of fontFamilies) {
    const stack = geometry?.[name];
    if (isFontStack(stack)) tokens[prefix + name] = stack.join(",");
  }
  return tokens;
};

export const uiCoreGeometryFromTokens = (tokens: Readonly<Record<string, string>>) => {
  const geometry: UiCoreGeometry = {};
  for (const name of numericSettings) {
    const token = tokens[prefix + name];
    if (typeof token !== "string" || !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(token)) continue;
    const value = Number(token);
    if (validNumber(name, value)) geometry[name] = value;
  }
  const styles: Partial<Record<StyleName, string>> = {};
  for (const name of styleNames) {
    const value = tokens[prefix + name];
    if (isStyle(name, value)) styles[name] = value;
  }
  Object.assign(geometry, styles);
  for (const name of fontFamilies) {
    const stack = tokens[prefix + name]?.split(",");
    if (isFontStack(stack)) geometry[name] = stack;
  }
  return geometry;
};
