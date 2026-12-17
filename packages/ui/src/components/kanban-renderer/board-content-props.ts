import type { ComponentProps } from "react";
import type { ScrollArea } from "@/components/primitives/scroll-area";
export const boardContentProps = (
  laneColumns: number,
  provider: boolean,
): ComponentProps<typeof ScrollArea>["contentProps"] => {
  if (laneColumns)
    return {
      display: "flex",
      flexDirection: "column",
      gap: "xs",
      px: "xs",
      pb: "xs",
      minWidth: `calc(${laneColumns} * (260px + token(spacing.xs)) + token(spacing.xs))`,
    };
  if (provider)
    return {
      display: "flex",
      flexDirection: "column",
      padding: "xs",
      minH: "100%",
      height: "100%",
      minW: "100%",
      width: "max-content",
    };
  return { display: "flex", alignItems: "stretch", gap: "xs", padding: "xs", minH: "100%" };
};
