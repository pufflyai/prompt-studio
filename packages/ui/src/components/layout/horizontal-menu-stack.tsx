import type { ComponentPropsWithRef } from "react";
import "./horizontal-menu-stack.css";

export function HorizontalMenuStack({ className, ...props }: ComponentPropsWithRef<"div">) {
  return (
    <div
      {...props}
      className={className ? `pstdio-horizontal-menu-stack ${className}` : "pstdio-horizontal-menu-stack"}
    />
  );
}
