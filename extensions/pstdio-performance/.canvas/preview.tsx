import "@ui-sdk/core/web.css";

import type { CanvasPreview, CanvasTheme } from "@pstdio/canvas";
import { type ReactNode, useLayoutEffect } from "react";

const colors = {
  "--ui-background": "colors.bg",
  "--ui-foreground": "colors.fg",
  "--ui-muted": "colors.bg.muted",
  "--ui-muted-foreground": "colors.fg.muted",
  "--ui-border": "colors.border",
  "--ui-ring": "colors.border.accent",
  "--ui-primary": "colors.bg.button.primary.default",
  "--ui-primary-foreground": "colors.fg.button.primary.default",
  "--pstdio-surface-subtle": "colors.bg.subtle",
  "--pstdio-border-subtle": "colors.border.subtle",
  "--pstdio-fg-disabled": "colors.fg.subtle",
  "--pstdio-fg-info": "colors.fg.info",
  "--pstdio-fg-warning": "colors.fg.warning",
  "--pstdio-fg-error": "colors.fg.error",
  "--pstdio-bg-info": "colors.bg.info",
  "--pstdio-bg-warning": "colors.bg.warning",
  "--pstdio-bg-error": "colors.bg.error",
};

const FrameTheme = ({ theme, children }: { theme: CanvasTheme; children: ReactNode }) => {
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    const previousScheme = style.colorScheme;
    const colorValues = Object.entries(colors).flatMap(([property, token]) => {
      const value = theme.tokens?.[token];
      return value ? [[property, value] as const] : [];
    });
    const spacing = Number(theme.tokens?.["uiCore.spacing"]);
    const spacingValues = [
      ["--ui-spacing", Number.isFinite(spacing) && spacing >= 0 ? `${spacing}px` : "0.25rem"],
      ["--pstdio-space-xs", "var(--ui-spacing)"],
      ["--pstdio-space-md", "calc(var(--ui-spacing) * 2)"],
      ["--pstdio-space-lg", "calc(var(--ui-spacing) * 3)"],
      ["--pstdio-space-xl", "calc(var(--ui-spacing) * 4)"],
    ] as const;
    const properties = [...colorValues, ...spacingValues].map(([property, value]) => ({
      property,
      value,
      previous: style.getPropertyValue(property),
    }));
    style.colorScheme = theme.mode;
    for (const { property, value } of properties) style.setProperty(property, value);
    return () => {
      style.colorScheme = previousScheme;
      for (const { property, previous } of properties) {
        if (previous) style.setProperty(property, previous);
        else style.removeProperty(property);
      }
    };
  }, [theme]);
  return children;
};

const preview: CanvasPreview = {
  decorators: [
    (Frame, { theme }) => (
      <FrameTheme theme={theme}>
        <Frame />
      </FrameTheme>
    ),
  ],
};
export default preview;
