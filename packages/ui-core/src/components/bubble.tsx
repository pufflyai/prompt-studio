import type { ComponentProps } from "react";

export const Bubble = ({ className, ...props }: ComponentProps<"div">) => (
  <div {...props} className={className ? `pstdio-bubble ${className}` : "pstdio-bubble"} />
);
