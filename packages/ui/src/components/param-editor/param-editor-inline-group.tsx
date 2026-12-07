import type { ComponentProps } from "react";

// A horizontal row for controls that share a line, such as paired X and Y inputs.
export const ParamEditorInlineGroup = ({ className, style, ...props }: ComponentProps<"div">) => (
  <div
    {...props}
    className={["pstdio-row", className].filter(Boolean).join(" ")}
    style={{ alignItems: "center", gap: "var(--pstdio-space-xs)", minWidth: 0, ...style }}
  />
);
