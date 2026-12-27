import { Flex } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { PanelSwitches, type PanelSwitchesProps } from "./panel-switches";

interface FloatingControlsProps extends PanelSwitchesProps {
  edge: "top" | "bottom";
  actions: ReactNode[];
}

/** Buttons that lie over a view's body, for a canvas or another view that fills its space. Each side has one group.
 * An open panel closes from its own title, so its button leaves the body. */
export const FloatingControls = (props: FloatingControlsProps) => {
  const { edge, actions, panels, open, onToggle } = props;
  return (["left", "right"] as const).map((side) => {
    const own = panels.filter(({ child }) => child.side === side && !open.includes(child));
    const buttons = side === "right" ? actions : [];
    if (!own.length && !buttons.length) return null;
    return (
      <Flex
        key={side}
        role="group"
        data-view-floating-controls={edge}
        position="absolute"
        zIndex="docked"
        gap="2xs"
        p="2xs"
        borderRadius="sm"
        bg="bg/80"
        {...{ [edge]: "sm", [side]: "sm" }}
      >
        {buttons}
        <PanelSwitches panels={own} open={open} onToggle={onToggle} />
      </Flex>
    );
  });
};
