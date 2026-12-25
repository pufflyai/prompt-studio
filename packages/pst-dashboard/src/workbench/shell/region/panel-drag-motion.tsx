import { Box } from "@chakra-ui/react";
import { useDndContext, useDndMonitor } from "@dnd-kit/core";
import { glideFrom, Portal } from "@pstdio/ui";
import { useState } from "react";
import { DockedPanelPreview } from "./docked-panel-preview";

const panelBounds = (region: string) => {
  const handle = document.querySelector(`[data-workbench-panel-drag="${region}"]`);
  return (handle?.closest("[data-workbench-panel]") ?? handle)?.getBoundingClientRect();
};

/** Until the pointer reaches another place, a release leaves the panel where it is. */
const CurrentPlace = ({ region, title }: { region: string; title?: string }) => {
  const [bounds] = useState(() => panelBounds(region));
  if (!bounds) return null;
  const { left, top, width, height } = bounds;
  return (
    <Portal>
      <Box
        position="fixed"
        zIndex="overlay"
        pointerEvents="none"
        aria-hidden
        data-workbench-current-place={region}
        style={{ left, top, width, height }}
      >
        <DockedPanelPreview title={title} />
      </Box>
    </Portal>
  );
};

/** Live panels never move during a drag. They glide to the marked place on release. */
export const PanelDragMotion = ({ title }: { title?: string }) => {
  const { active, over } = useDndContext();
  const region: string | undefined = active?.data.current?.panelRegion;
  useDndMonitor({
    onDragEnd: (event) => {
      const moved: string | undefined = event.active.data.current?.panelRegion;
      const from = moved && event.over ? panelBounds(moved) : undefined;
      if (!moved || !from) return;
      requestAnimationFrame(() => {
        const handle = document.querySelector(`[data-workbench-panel-drag="${moved}"]`);
        const panel = handle?.closest("[data-workbench-panel]") ?? handle;
        if (panel) glideFrom(panel, from);
      });
    },
  });
  if (!region || over?.data.current?.position) return null;
  return <CurrentPlace key={region} region={region} title={title} />;
};
