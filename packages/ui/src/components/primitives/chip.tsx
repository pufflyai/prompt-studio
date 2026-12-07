import { Badge } from "@pstdio/ui-core/components";
import type { ComponentProps } from "react";
import "./chip.css";

export type ChipProps = ComponentProps<"span">;

export const Chip = ({ className, ...props }: ChipProps) => (
  <Badge {...props} className={["pstdio-chip", className].filter(Boolean).join(" ")} />
);
