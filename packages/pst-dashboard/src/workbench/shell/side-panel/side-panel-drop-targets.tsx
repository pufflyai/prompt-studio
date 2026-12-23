import { Box, Flex } from "@chakra-ui/react";
import { DragImage, floatingPanelGeometry, Portal } from "@pstdio/ui";
import { type RefObject, useLayoutEffect, useState } from "react";
import { sidePanelAlignments } from "./use-side-panel-position";

interface SidePanelDropTargetsProps {
  alignment?: (typeof sidePanelAlignments)[number];
  source: RefObject<HTMLElement | null>;
  bottom: string;
  surface?: "bubble" | "panel";
}

export const SidePanelDropTargets = (props: SidePanelDropTargetsProps) => {
  const { alignment, bottom, surface = "panel" } = props;
  const [node, setNode] = useState<HTMLElement | null>(null);
  const dragging = Boolean(alignment);
  useLayoutEffect(() => {
    setNode(dragging ? props.source.current : null);
  }, [dragging, props.source]);
  if (!alignment) return null;
  const inset = surface === "bubble" ? "6" : `${floatingPanelGeometry.inset}px`;
  return (
    <Portal>
      {node ? (
        <Flex
          position="fixed"
          left={inset}
          right={inset}
          bottom={bottom}
          pointerEvents="none"
          zIndex="docked"
          justify={{ left: "flex-start", center: "center", right: "flex-end" }[alignment]}
        >
          <DragImage source={node} placeholder />
        </Flex>
      ) : null}
      <Flex
        aria-hidden
        position="fixed"
        left={inset}
        right={inset}
        bottom={bottom}
        justify="space-between"
        zIndex="overlay"
        pointerEvents="none"
      >
        {sidePanelAlignments.map((slot) => (
          <Box
            key={slot}
            data-side-panel-drop-slot={slot}
            data-drop-surface={surface}
            data-drop-active={slot === alignment || undefined}
            layerStyle="panelSnapIndicator"
          />
        ))}
      </Flex>
    </Portal>
  );
};
