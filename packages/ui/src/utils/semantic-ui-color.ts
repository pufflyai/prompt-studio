const semanticColors: Record<string, string> = {
  bg: "var(--ui-background)",
  "bg.panel": "var(--pstdio-widget-background)",
  "bg.active": "var(--pstdio-surface-selected)",
  "bg.hover": "var(--pstdio-surface-hover)",
  "bg.muted": "var(--ui-muted)",
  "bg.subtle": "var(--pstdio-surface-subtle)",
  fg: "var(--ui-foreground)",
  "fg.muted": "var(--ui-muted-foreground)",
  "fg.subtle": "var(--pstdio-fg-disabled)",
  "fg.info": "var(--pstdio-fg-info)",
  "fg.success": "var(--pstdio-fg-success)",
  "fg.warning": "var(--pstdio-fg-warning)",
  "fg.error": "var(--pstdio-fg-error)",
  "fg.menu-item.secondary": "var(--ui-muted-foreground)",
  "border.subtle": "var(--pstdio-border-subtle)",
};

const tagColors = new Set(["gray", "red", "orange", "yellow", "green", "teal", "blue", "cyan", "purple", "pink"]);

export const semanticUiColor = (color: string | undefined) => {
  if (!color) return undefined;
  if (Object.hasOwn(semanticColors, color)) return semanticColors[color];
  const [palette, shade] = color.split(".");
  if (shade && tagColors.has(palette)) {
    return `var(--chakra-colors-${palette}-${shade}, var(--pstdio-tag-${palette}))`;
  }
  return color;
};
