import { promptFontFamilies, type UiCoreGeometry, uiCoreFontStack } from "pstdio-theme";

const length = (value: number | undefined, fallback: string) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? `${value}px` : fallback;

export const geometryVariables = (geometry?: UiCoreGeometry) => {
  const font = uiCoreFontStack(geometry?.fontFamily);
  const raisedButtons = geometry?.buttonBorderStyle === "outset";
  const baseRadius = length(geometry?.radius, "4px");
  return {
    "--ui-font-sans": font ?? promptFontFamilies.body,
    "--ui-font-mono":
      uiCoreFontStack(geometry?.monoFontFamily) ?? 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    "--pstdio-font-interface": font ?? promptFontFamilies.interface,
    "--pstdio-font-navigation": "var(--pstdio-font-interface)",
    "--ui-spacing": length(geometry?.spacing, "0.25rem"),
    "--ui-font-size": length(geometry?.fontSize, "0.875rem"),
    "--pstdio-font-title": length(geometry?.titleSize, "calc(var(--ui-font-size) * 1.65)"),
    "--pstdio-font-heading": length(geometry?.headingSize, "calc(var(--ui-font-size) * 1.2)"),
    "--pstdio-font-subtitle": length(geometry?.subtitleSize, "calc(var(--ui-font-size) * 1.075)"),
    "--pstdio-font-label": length(geometry?.labelSize, "calc(var(--ui-font-size) * 0.8)"),
    "--pstdio-font-caption": length(geometry?.captionSize, "calc(var(--ui-font-size) * 0.75)"),
    "--ui-radius": baseRadius,
    "--pstdio-button-radius": length(geometry?.buttonRadius, baseRadius),
    "--pstdio-menu-item-radius": raisedButtons ? baseRadius : "0px",
    "--pstdio-border-width": length(geometry?.borderWidth, "1px"),
    "--pstdio-focus-width": length(geometry?.focusWidth, "1px"),
    "--pstdio-icon-stroke-width": String(
      typeof geometry?.iconStrokeWidth === "number" &&
        Number.isFinite(geometry.iconStrokeWidth) &&
        geometry.iconStrokeWidth >= 0
        ? geometry.iconStrokeWidth
        : 2,
    ),
    "--pstdio-icon-size": length(geometry?.iconSize, "1rem"),
    "--pstdio-control-height": length(geometry?.controlHeight, "calc(var(--ui-spacing) * 8)"),
    "--pstdio-scrollbar-size": length(geometry?.scrollbarSize, "0.625rem"),
    "--pstdio-scrollbar-inset": length(geometry?.scrollbarInset, "var(--pstdio-space-2xs)"),
    "--pstdio-scrollbar-style": geometry?.scrollbarStyle === "beveled" ? "beveled" : "overlay",
    "--pstdio-alert-style": geometry?.alertStyle === "framed" ? "framed" : "plain",
    "--pstdio-control-padding": length(geometry?.controlPadding, "calc(var(--ui-spacing) * 3)"),
    "--pstdio-panel-padding": length(geometry?.panelPadding, "calc(var(--ui-spacing) * 3)"),
    "--pstdio-radius-full": length(geometry?.fullRadius, "50%"),
    "--pstdio-radius-pill": length(geometry?.pillRadius, "999px"),
    "--pstdio-avatar-radius": length(geometry?.avatarRadius, "var(--pstdio-radius-full)"),
    "--pstdio-tab-border-width": length(
      geometry?.tabBorderWidth,
      geometry?.tabStyle === "beveled" ? "var(--pstdio-border-width)" : "0px",
    ),
    "--pstdio-tab-radius": length(geometry?.tabRadius, baseRadius),
    "--pstdio-tab-gap": length(geometry?.tabGap, "var(--pstdio-space-xs)"),
    "--pstdio-tab-padding": length(geometry?.tabPadding, "calc(var(--pstdio-control-padding) * 0.75)"),
    "--pstdio-tab-selected-rise": length(geometry?.tabSelectedRise, "var(--pstdio-space-2xs)"),
    "--pstdio-tab-style": geometry?.tabStyle === "beveled" ? "beveled" : "flat",
    "--pstdio-button-border-style": raisedButtons ? "outset" : "solid",
    "--pstdio-quiet-action-border": raisedButtons ? "var(--ui-input)" : "initial",
    "--pstdio-quiet-action-background": raisedButtons ? "var(--ui-background)" : "transparent",
    "--pstdio-quiet-action-foreground": raisedButtons ? "var(--ui-foreground)" : "var(--ui-muted-foreground)",
    "--pstdio-input-border-style": geometry?.inputBorderStyle === "inset" ? "inset" : "solid",
  };
};
