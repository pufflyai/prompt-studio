import type { CanvasPreview } from "@pstdio/canvas";
import type { CSSProperties } from "react";
import "../cloud.css";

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
const preview: CanvasPreview = {
  decorators: [
    (Frame, { theme }) => {
      const colors = Object.fromEntries(
        Object.entries(colorTokens).map(([property, token]) => [property, theme.tokens?.[token]]),
      );
      return (
        <div
          className={theme.mode === "dark" ? "cloud-view cloud-preview dark" : "cloud-view cloud-preview"}
          style={colors as CSSProperties}
        >
          <Frame />
        </div>
      );
    },
  ],
};
export default preview;
