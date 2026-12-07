import type { ComponentPropsWithRef } from "react";
import "./drop-indicator.css";

interface DropIndicatorProps extends ComponentPropsWithRef<"div"> {
  orientation?: "horizontal" | "vertical";
}

export const DropIndicator = (props: DropIndicatorProps) => {
  const { orientation = "horizontal", className, ...rest } = props;
  return (
    <div
      aria-hidden
      {...rest}
      className={["pstdio-drop-indicator", className].filter(Boolean).join(" ")}
      data-orientation={orientation}
    />
  );
};
