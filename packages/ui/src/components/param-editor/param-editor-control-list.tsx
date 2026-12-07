import type { ComponentProps } from "react";

// A vertical stack of control items with consistent authoring density. Use it to
// compose control layouts outside a full <ParamEditor> section.
export const ParamEditorControlList = ({ className, style, ...props }: ComponentProps<"div">) => (
  <div
    {...props}
    className={["pstdio-stack", className].filter(Boolean).join(" ")}
    style={{ gap: "var(--pstdio-space-md)", minWidth: 0, ...style }}
  />
);
