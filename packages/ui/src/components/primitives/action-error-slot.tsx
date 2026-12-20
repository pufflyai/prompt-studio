import { Box } from "@chakra-ui/react";
import type { ReactNode } from "react";

interface ActionErrorSlotProps {
  children: ReactNode;
  edge?: "top" | "bottom" | "above" | "below" | "below-end";
}

/** Anchors feedback to a positioned owner without changing the owner's layout. */
export const ActionErrorSlot = (props: ActionErrorSlotProps) => {
  const { children, edge = "bottom" } = props;
  const below = edge === "below" || edge === "below-end";
  const top = below ? "100%" : undefined;
  const bottom = edge === "above" ? "100%" : undefined;
  return (
    <Box
      position="absolute"
      top={edge === "top" ? "xs" : top}
      bottom={edge === "bottom" ? "xs" : bottom}
      insetInline={below ? undefined : "xs"}
      insetInlineStart={edge === "below" ? "0" : undefined}
      insetInlineEnd={edge === "below-end" ? "0" : undefined}
      minW={below ? "2xs" : undefined}
      zIndex="docked"
      pointerEvents="none"
      display="grid"
      justifyItems="start"
      gap="2xs"
      css={{ "& > *": { pointerEvents: "auto" } }}
    >
      {children}
    </Box>
  );
};
