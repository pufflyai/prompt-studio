import type { CanvasPreview, CanvasTheme } from "@pstdio/canvas";
import { type ReactNode, useLayoutEffect } from "react";

const colorTokens = {
  "--ui-background": "colors.bg",
  "--ui-foreground": "colors.fg",
  "--ui-muted": "colors.bg.muted",
  "--ui-muted-foreground": "colors.fg.muted",
  "--ui-border": "colors.border",
  "--ui-ring": "colors.border.accent",
  "--ui-primary": "colors.bg.button.primary.default",
  "--ui-primary-foreground": "colors.fg.button.primary.default",
  "--ui-destructive": "colors.fg.error",
};

const HomePreviewTheme = ({ theme, children }: { theme: CanvasTheme; children: ReactNode }) => {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousDark = root.classList.contains("dark");
    const previousScheme = root.style.colorScheme;
    const values = Object.entries(colorTokens).flatMap(([property, token]) => {
      const value = theme.tokens?.[token];
      return value ? [{ property, value, previous: root.style.getPropertyValue(property) }] : [];
    });
    root.classList.toggle("dark", theme.mode === "dark");
    root.style.colorScheme = theme.mode;
    for (const { property, value } of values) root.style.setProperty(property, value);
    return () => {
      root.classList.toggle("dark", previousDark);
      root.style.colorScheme = previousScheme;
      for (const { property, previous } of values) {
        if (previous) root.style.setProperty(property, previous);
        else root.style.removeProperty(property);
      }
    };
  }, [theme]);
  return children;
};

const preview: CanvasPreview = {
  decorators: [
    (Frame, { theme }) => (
      <HomePreviewTheme theme={theme}>
        <Frame />
      </HomePreviewTheme>
    ),
  ],
};
export default preview;
