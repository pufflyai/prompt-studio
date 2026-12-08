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

export type UiCoreGeometry = Partial<Record<(typeof uiCoreLengths)[number], number>> & {
  /** Measurements are in CSS pixels. Supported button border styles are solid and outset. */
  buttonBorderStyle?: string;
  inputBorderStyle?: "solid" | "inset";
  alertStyle?: "plain" | "framed";
  scrollbarStyle?: "overlay" | "beveled";
  fontFamily?: readonly string[];
  monoFontFamily?: readonly string[];
  tabStyle?: "flat" | "beveled";
};

const prefix = "uiCore.";
const borderStyleKey = `${prefix}buttonBorderStyle`;
const inputBorderStyleKey = `${prefix}inputBorderStyle`;
const tabStyleKey = `${prefix}tabStyle`;
const alertStyleKey = `${prefix}alertStyle`;
const scrollbarStyleKey = `${prefix}scrollbarStyle`;
const fontFamilies = ["fontFamily", "monoFontFamily"] as const;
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
  for (const name of uiCoreLengths) {
    const value = geometry?.[name];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) tokens[prefix + name] = String(value);
  }
  if (geometry?.buttonBorderStyle === "solid" || geometry?.buttonBorderStyle === "outset") {
    tokens[borderStyleKey] = geometry.buttonBorderStyle;
  }
  if (geometry?.inputBorderStyle === "solid" || geometry?.inputBorderStyle === "inset")
    tokens[inputBorderStyleKey] = geometry.inputBorderStyle;
  for (const name of fontFamilies) {
    const stack = geometry?.[name];
    if (isFontStack(stack)) tokens[prefix + name] = stack.join(",");
  }
  if (geometry?.tabStyle === "flat" || geometry?.tabStyle === "beveled") tokens[tabStyleKey] = geometry.tabStyle;
  if (geometry?.alertStyle === "plain" || geometry?.alertStyle === "framed")
    tokens[alertStyleKey] = geometry.alertStyle;
  if (geometry?.scrollbarStyle === "overlay" || geometry?.scrollbarStyle === "beveled")
    tokens[scrollbarStyleKey] = geometry.scrollbarStyle;
  return tokens;
};

export const uiCoreGeometryFromTokens = (tokens: Readonly<Record<string, string>>) => {
  const geometry: UiCoreGeometry = {};
  for (const name of uiCoreLengths) {
    const token = tokens[prefix + name];
    if (typeof token !== "string" || !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(token)) continue;
    const value = Number(token);
    if (Number.isFinite(value)) geometry[name] = value;
  }
  const borderStyle = tokens[borderStyleKey];
  if (borderStyle === "solid" || borderStyle === "outset") geometry.buttonBorderStyle = borderStyle;
  const inputStyle = tokens[inputBorderStyleKey];
  if (inputStyle === "solid" || inputStyle === "inset") geometry.inputBorderStyle = inputStyle;
  for (const name of fontFamilies) {
    const stack = tokens[prefix + name]?.split(",");
    if (isFontStack(stack)) geometry[name] = stack;
  }
  const tabStyle = tokens[tabStyleKey];
  if (tabStyle === "flat" || tabStyle === "beveled") geometry.tabStyle = tabStyle;
  const alertStyle = tokens[alertStyleKey];
  if (alertStyle === "plain" || alertStyle === "framed") geometry.alertStyle = alertStyle;
  const scrollbarStyle = tokens[scrollbarStyleKey];
  if (scrollbarStyle === "overlay" || scrollbarStyle === "beveled") geometry.scrollbarStyle = scrollbarStyle;
  return geometry;
};
