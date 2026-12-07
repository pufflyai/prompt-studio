import { resolveIconComponent } from "@pstdio/ui";
import type { AriaAttributes, CSSProperties } from "react";

export interface WorkbenchIconProps extends AriaAttributes {
  name?: string;
  size?: number | string;
  color?: string;
  className?: string;
  style?: CSSProperties;
  role?: string;
}

const colors: Record<string, string> = {
  fg: "var(--ui-foreground)",
  "fg.muted": "var(--ui-muted-foreground)",
  "fg.subtle": "var(--pstdio-fg-disabled)",
  "fg.button.primary.default": "var(--ui-primary-foreground)",
  "fg.success": "var(--pstdio-fg-success)",
  "fg.warning": "var(--pstdio-fg-warning)",
  "fg.error": "var(--pstdio-fg-error)",
  "fg.info": "var(--pstdio-fg-info)",
};

export const WorkbenchIcon = ({ name, size = 14, color, style, ...props }: WorkbenchIconProps) => {
  const Glyph = name && resolveIconComponent(name);
  if (!Glyph) return null;
  return (
    <Glyph
      aria-hidden="true"
      data-workbench-icon=""
      {...props}
      style={{ width: size, height: size, flexShrink: 0, color: color && (colors[color] ?? color), ...style }}
    />
  );
};
