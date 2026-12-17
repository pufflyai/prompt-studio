import { uiCoreFontStack, uiCoreGeometryFromTokens } from "pstdio-theme";
import { spacing } from "./primitives/sizes";

/**
 * Themes can change shape as well as colour: a `pstdio.uiCore` block in a theme JSON (for example
 * the bundled Windows 98 and 8-bit themes) sets radius, border width, spacing, fonts and bevelled
 * controls. `createThemeTokens` keeps it as `uiCore.*` tokens. This turns those tokens into Chakra
 * token overrides, so they are applied as `--chakra-*` variables like every colour, and reach
 * extension webviews through the same theme bridge. The bevels themselves are drawn by
 * `themeGeometryGlobalCss`, which reads the `--chakra-uiCore-*` style flags.
 */

const DEFAULT_SPACING_PX = 4;
const radiusTokens = ["2xs", "xs", "compact", "sm", "md", "lg", "xl", "2xl", "3xl", "4xl", "l1", "l2", "l3"] as const;
const fontTokens = ["body", "heading", "label", "brand", "display", "document"] as const;
/** Layout names that scale with the theme's spacing unit. Purpose-built sizes keep their value. */
const scaledSpacing = [
  "3xs",
  "2xs",
  "xs",
  "compact",
  "sm",
  "comfortable",
  "md",
  "lg",
  "xl",
  "2xl",
  "3xl",
  "3.5xl",
  "4xl",
  "4.5xl",
  "5xl",
  "panel-gap",
] as const satisfies readonly (keyof typeof spacing)[];

const px = (value: number) => `${value}px`;
const bevelLengths = [
  ["borderWidth", "pstdio.border-width"],
  ["scrollbarSize", "pstdio.scrollbar-size"],
  ["tabRadius", "pstdio.tab-radius"],
  ["tabSelectedRise", "pstdio.tab-rise"],
] as const;

const documentSizes = [
  ["documentFontSize", "font-sizes.document"],
  ["documentHeading1Size", "font-sizes.document-h1"],
  ["documentHeading2Size", "font-sizes.document-h2"],
  ["documentHeading3Size", "font-sizes.document-h3"],
] as const;

/** Layout spacing scaled by the theme's spacing unit (4 px by default). */
const spacingTokens = (unit?: number) => {
  const out: Record<string, string> = {};
  if (unit === undefined || unit === DEFAULT_SPACING_PX) return out;
  const scale = unit / DEFAULT_SPACING_PX;
  for (const name of scaledSpacing) {
    const value = spacing[name].value;
    out[`spacing.${name}`] = value === "0" || value === "0rem" ? value : `calc(${value} * ${scale})`;
  }
  return out;
};

/** Chakra token overrides (`radii.md`, `fonts.body`, ...) for the `uiCore.*` tokens of a theme. */
export const themeGeometryTokens = (tokens: Readonly<Record<string, string>>) => {
  const geometry = uiCoreGeometryFromTokens(tokens);
  const out: Record<string, string> = {};

  if (geometry.radius !== undefined) for (const name of radiusTokens) out[`radii.${name}`] = px(geometry.radius);
  if (geometry.fullRadius !== undefined) out["radii.full"] = px(geometry.fullRadius);
  if (geometry.pillRadius !== undefined) out["radii.pill"] = px(geometry.pillRadius);

  const font = uiCoreFontStack(geometry.fontFamily);
  if (font) for (const name of fontTokens) out[`fonts.${name}`] = font;
  const mono = uiCoreFontStack(geometry.monoFontFamily);
  if (mono) out["fonts.mono"] = mono;
  // Set after `fontFamily`, so a theme's own display and document typefaces win over its interface font.
  const display = uiCoreFontStack(geometry.displayFontFamily);
  if (display) out["fonts.display"] = display;
  const documentFont = uiCoreFontStack(geometry.documentFontFamily);
  if (documentFont) out["fonts.document"] = documentFont;

  // Document text. The paths match Chakra's variable names (`--chakra-font-sizes-document`).
  for (const [name, token] of documentSizes) {
    const value = geometry[name];
    if (value !== undefined) out[token] = px(value);
  }
  if (geometry.documentLineHeight !== undefined) out["line-heights.document"] = String(geometry.documentLineHeight);
  if (geometry.documentHeadingWeight !== undefined)
    out["font-weights.document-heading"] = String(geometry.documentHeadingWeight);

  Object.assign(out, spacingTokens(geometry.spacing));

  // Bevel edges. Variables only, so a theme without them keeps every control as it was.
  for (const [name, token] of bevelLengths) {
    const value = geometry[name];
    if (value !== undefined) out[token] = px(value);
  }
  if (geometry.borderWidth !== undefined) out["pstdio.thick-borders"] = "on";
  return out;
};

const v = (name: string, fallback?: string) => `var(--chakra-${name}${fallback ? `, ${fallback}` : ""})`;
const width = v("pstdio-border-width", "2px");
const scrollbarSize = v("pstdio-scrollbar-size", "16px");
const light = v("colors-border-bevel-light", v("colors-bg-elevated"));
const dark = v("colors-border-bevel-dark", v("colors-border"));
const inputLight = v("colors-border-input-light", light);
const inputDark = v("colors-border-input-dark", dark);
const tabLight = v("colors-border-tab-light", light);
const selectedBg = v("colors-bg-selected", v("colors-bg-accent-primary-default"));
const selectedFg = v("colors-fg-selected", v("colors-fg-button-primary-default"));
const titleFg = v("colors-fg-alert-title", v("colors-fg-button-primary-default"));
const tabDark = v("colors-border-tab-dark", dark);

/** Raised edge: light top and left, dark bottom and right. `sunken` swaps them. */
const edge = (lit: string, shade: string, raised = true) => ({
  borderWidth: `${width} !important`,
  borderStyle: "solid !important",
  borderTopColor: `${raised ? lit : shade} !important`,
  borderLeftColor: `${raised ? lit : shade} !important`,
  borderBottomColor: `${raised ? shade : lit} !important`,
  borderRightColor: `${raised ? shade : lit} !important`,
});

const flag = (name: string, value: string) => `@container style(--chakra-uiCore-${name}: ${value})`;

const buttons = ".chakra-button";
const pressed = ":is(:active, [data-active], [aria-pressed=true], [data-state=on], [aria-expanded=true])";
/** Flat button variants (ghost, link, filter) clear these in the button recipe; see `flatBevel`. */
const buttonLight = `var(--pstdio-edge-light, ${light})`;
const buttonDark = `var(--pstdio-edge-dark, ${dark})`;
const inputs =
  ":is(.chakra-input, .chakra-textarea, .chakra-select__trigger, .chakra-number-input__control, [data-scope=checkbox][data-part=control], [data-scope=radio-group][data-part=item-control], [data-scope=combobox][data-part=control], .ps-chat-composer__input)";
/** Inputs that hold text: these get the theme's field colour, the white well of a classic desktop. */
const textFields = ":is(.chakra-input, .chakra-textarea, .chakra-number-input__control, .ps-chat-composer__input)";
const tabTriggers = ".chakra-tabs__trigger, [data-scope=tabs][data-part=trigger]";
const tabLists = ".chakra-tabs__list, [data-scope=tabs][data-part=list]";
const selectedRows =
  ":is([role=option], [role=treeitem], [role=row], [role=gridcell], [role=listitem])[aria-selected=true]";
const frames =
  ".chakra-alert__root, .chakra-dialog__content, [data-scope=dialog][data-part=content], .chakra-menu__content, [data-scope=menu][data-part=content], .chakra-popover__content, [data-scope=popover][data-part=content]";

/**
 * Bevelled controls for themes that ask for them. Style queries read the theme's flags from
 * inherited custom properties, so the same CSS works in the app and in every webview. The rules sit
 * in Chakra's global layer, below recipes, so they need `!important` to win over recipe borders.
 */
export const themeGeometryGlobalCss = {
  // A theme's border width applies to every bordered control, bevelled or not. Borders a recipe
  // turns off (`border: none`) stay off: width has no effect without a style.
  "@container style(--chakra-pstdio-thick-borders: on)": {
    [`${buttons}, ${inputs}, ${frames}`]: { borderWidth: `${width} !important` },
  },
  [flag("buttonBorderStyle", "outset")]: {
    [buttons]: {
      ...edge(buttonLight, buttonDark),
      boxShadow: "none !important",
      // A flat variant raises on hover and keyboard focus, like a classic toolbar button.
      [`&:is(:hover, :focus-visible), &${pressed}`]: {
        "--pstdio-edge-light": "initial !important",
        "--pstdio-edge-dark": "initial !important",
      },
      [`&${pressed}`]: edge(buttonLight, buttonDark, false),
      // A disabled button keeps its raised face; only the label greys out, etched into the face.
      "&:is(:disabled, [data-disabled])": {
        background: `var(--pstdio-edge-light, ${v("colors-bg-button-disabled", v("colors-bg"))}) !important`,
        color: `${v("colors-fg-button-disabled", v("colors-fg-subtle"))} !important`,
        textShadow: `1px 1px 0 ${light}`,
        opacity: "1 !important",
      },
    },
  },
  [flag("inputBorderStyle", "inset")]: {
    [inputs]: {
      ...edge(inputLight, inputDark, false),
      boxShadow: "none !important",
      "&:is([disabled], [data-disabled], [readonly], [data-readonly])": {
        background: `${v("colors-bg-input-disabled", v("colors-bg-muted"))} !important`,
      },
      "&:is([aria-invalid=true], [data-invalid])": { borderColor: `${v("colors-fg-error")} !important` },
      // The bevel replaces the recipes' focus border colour, so keyboard focus gets a dotted outline.
      "&:is(:focus-visible, [data-focus-visible])": {
        outline: `1px dotted ${v("colors-fg")} !important`,
        outlineOffset: "1px !important",
      },
    },
    [`${textFields}:not([disabled], [data-disabled], [readonly], [data-readonly])`]: {
      background: `${v("colors-bg-input", v("colors-bg"))} !important`,
      color: `${v("colors-fg-input", v("colors-fg"))} !important`,
      // A text field draws its focus rectangle inside the well, clear of the sunken edge.
      "&:is(:focus, :focus-visible)": {
        outline: `1px dotted ${v("colors-fg-input", v("colors-fg"))} !important`,
        outlineOffset: "-4px !important",
      },
    },
  },
  [flag("tabStyle", "beveled")]: {
    // The strip's bottom edge is the top edge of the page below; the selected tab covers it, so the
    // tab and its page read as one raised surface.
    [tabLists]: {
      borderBottom: `${width} solid ${tabLight} !important`,
      alignItems: "flex-end !important",
      paddingBottom: "0 !important",
      // Some strips wrap each tab (for tooltips or drag handles); pin those wrappers to the edge too.
      [`& > :has(${tabTriggers})`]: { alignSelf: "stretch", display: "flex", alignItems: "flex-end" },
    },
    [tabTriggers]: {
      ...edge(tabLight, tabDark),
      borderBottomWidth: "0 !important",
      borderTopLeftRadius: `${v("pstdio-tab-radius", "0px")} !important`,
      borderTopRightRadius: `${v("pstdio-tab-radius", "0px")} !important`,
      background: `${v("colors-bg-tab", v("colors-bg-subtle"))} !important`,
      color: `${v("colors-fg-tab", v("colors-fg-muted"))} !important`,
      boxShadow: "none !important",
      "&:hover": { background: `${v("colors-bg-tab-hover", v("colors-bg-hover"))} !important` },
      "&:is([aria-selected=true], [data-selected])": {
        position: "relative",
        zIndex: 1,
        background: `${v("colors-bg-tab-selected", v("colors-bg-muted"))} !important`,
        color: `${v("colors-fg-tab-selected", v("colors-fg"))} !important`,
        // Open and closed tabs share one box, so they line up. A copy of the open tab painted one
        // border-width lower covers the strip's edge beneath it.
        boxShadow: `0 ${width} 0 0 ${v("colors-bg-tab-selected", v("colors-bg-muted"))} !important`,
        transform: "none !important",
      },
    },
  },
  [flag("selectionStyle", "inverted")]: {
    // Text and icons inside a selected row read the fg tokens, so redefining them here turns every
    // label, muted caption and icon in the row to the selection text colour.
    [selectedRows]: {
      background: `${selectedBg} !important`,
      color: `${selectedFg} !important`,
      "--chakra-colors-fg": selectedFg,
      "--chakra-colors-fg-muted": selectedFg,
      "--chakra-colors-fg-subtle": selectedFg,
    },
    // Badges and tags keep a surface of their own, so they invert too instead of turning white on grey.
    [`${selectedRows} :is(.chakra-badge, .chakra-tag__root, [data-scope=tag][data-part=root])`]: {
      background: `${selectedFg} !important`,
      color: `${selectedBg} !important`,
    },
  },
  [flag("alertStyle", "framed")]: {
    [frames]: {
      ...edge(light, dark),
      boxShadow: "none !important",
    },
    ".chakra-alert__root": {
      background: `${v("colors-bg-alert", v("colors-bg"))} !important`,
      color: `${v("colors-fg-alert", v("colors-fg"))} !important`,
    },
    // A title bar only for headers that hold a title, not ones that hold a search field.
    ":is(.chakra-dialog__header, [data-scope=dialog][data-part=header]):not(:has(input, textarea, [contenteditable=true]))":
      {
        background: `${v("colors-bg-alert-title", v("colors-bg-accent-primary-default"))} !important`,
        color: `${titleFg} !important`,
        // Descriptions and the close button read the fg tokens; point them at the title bar's text.
        "--chakra-colors-fg": titleFg,
        "--chakra-colors-fg-muted": titleFg,
        "--chakra-colors-fg-subtle": titleFg,
      },
  },
  [flag("scrollbarStyle", "beveled")]: {
    // Native `::-webkit-scrollbar` styles only apply while the standard properties stay `auto`.
    "*": {
      scrollbarWidth: "auto !important",
      scrollbarColor: "auto !important",
    },
    "*::-webkit-scrollbar": {
      width: scrollbarSize,
      height: scrollbarSize,
    },
    // ScrollArea draws its own overlay rails. Where it shows a vertical rail, hide it and let the
    // viewport show the native one, so arrows, paging and dragging use the same scroller (as ui-core
    // does). Horizontal rails stay overlays: strips such as panel tabs rely on them taking no height.
    ":is(.chakra-scroll-area__scrollbar, [data-scope=scroll-area][data-part=scrollbar])[data-orientation=vertical], :is(.chakra-scroll-area__corner, [data-scope=scroll-area][data-part=corner])":
      { display: "none !important" },
    ":is(.chakra-scroll-area__viewport, [data-scope=scroll-area][data-part=viewport])::-webkit-scrollbar": {
      display: "block !important",
      width: "0 !important",
      height: "0 !important",
    },
    ":is(.chakra-scroll-area__root, [data-scope=scroll-area][data-part=root]):has(> [data-part=scrollbar][data-orientation=vertical]) > :is(.chakra-scroll-area__viewport, [data-part=viewport])::-webkit-scrollbar":
      { width: `${scrollbarSize} !important` },
    "*::-webkit-scrollbar-track, *::-webkit-scrollbar-corner": {
      background: v("colors-bg-scrollbar-track", v("colors-bg-muted")),
    },
    // The classic track is a one-pixel checkerboard of the light bevel and the control face.
    "*::-webkit-scrollbar-track": {
      backgroundImage: `repeating-conic-gradient(${light} 0 25%, ${v("colors-bg-scrollbar-thumb", v("colors-bg"))} 0 50%)`,
      backgroundSize: "2px 2px",
    },
    "*::-webkit-scrollbar-thumb, *::-webkit-scrollbar-button": {
      ...edge(light, dark),
      borderRadius: "0 !important",
      backgroundColor: v("colors-bg-scrollbar-thumb", v("colors-bg")),
    },
    "*::-webkit-scrollbar-thumb:active, *::-webkit-scrollbar-button:active": edge(light, dark, false),
    // One arrow button at each end, each drawn as a small solid triangle.
    "*::-webkit-scrollbar-button": {
      display: "block",
      width: scrollbarSize,
      height: scrollbarSize,
      backgroundImage: `conic-gradient(from var(--pstdio-arrow-angle) at var(--pstdio-arrow-point), ${v("colors-fg")} 90deg, transparent 0)`,
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
      backgroundSize: `calc(${scrollbarSize} * 0.45) calc(${scrollbarSize} * 0.45)`,
    },
    "*::-webkit-scrollbar-button:start:increment, *::-webkit-scrollbar-button:end:decrement": { display: "none" },
    "*::-webkit-scrollbar-button:vertical:decrement": {
      "--pstdio-arrow-angle": "135deg",
      "--pstdio-arrow-point": "50% 20%",
    },
    "*::-webkit-scrollbar-button:vertical:increment": {
      "--pstdio-arrow-angle": "315deg",
      "--pstdio-arrow-point": "50% 80%",
    },
    "*::-webkit-scrollbar-button:horizontal:decrement": {
      "--pstdio-arrow-angle": "45deg",
      "--pstdio-arrow-point": "20% 50%",
    },
    "*::-webkit-scrollbar-button:horizontal:increment": {
      "--pstdio-arrow-angle": "225deg",
      "--pstdio-arrow-point": "80% 50%",
    },
  },
  [flag("focusStyle", "dotted")]: {
    // Classic desktops mark keyboard focus with a dotted rectangle inside the control.
    ":focus-visible": {
      outline: `1px dotted ${v("colors-fg")} !important`,
      outlineOffset: "-4px !important",
      boxShadow: "none !important",
    },
  },
} as const;

/**
 * Button variants that have no border keep it hidden in bevelled themes until hovered, focused or
 * pressed. Spread into those variants of the button recipe. Outside bevelled themes it does nothing.
 */
export const flatBevel = {
  "--pstdio-edge-light": "transparent",
  "--pstdio-edge-dark": "transparent",
} as const;
