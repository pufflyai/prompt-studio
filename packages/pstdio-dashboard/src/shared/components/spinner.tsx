import type { ComponentProps } from "react";

export const Spinner = (props: ComponentProps<"span">) => (
  <span data-dashboard-spinner="" role={props["aria-label"] ? "status" : undefined} {...props} />
);
