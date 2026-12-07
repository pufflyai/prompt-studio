import { resolveIconComponent } from "@pstdio/ui";
import { type AriaAttributes, type CSSProperties, useContext } from "react";

import { WorkbenchColorTokens } from "../theme/workbench-color-tokens";

export interface WorkbenchIconProps extends AriaAttributes {
  name?: string;
  size?: number | string;
  color?: string;
  className?: string;
  style?: CSSProperties;
  role?: string;
}

export const WorkbenchIcon = ({ name, size = 14, color, style, ...props }: WorkbenchIconProps) => {
  const colors = useContext(WorkbenchColorTokens);
  const Glyph = name && resolveIconComponent(name);
  if (!Glyph) return null;
  return (
    <Glyph
      aria-hidden="true"
      data-workbench-icon=""
      {...props}
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        color: color && (colors[`colors.${color}`] ?? color),
        ...style,
      }}
    />
  );
};
