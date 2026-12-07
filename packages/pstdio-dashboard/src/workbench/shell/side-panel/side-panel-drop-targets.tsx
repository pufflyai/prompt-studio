import { floatingPanelGeometry, Portal } from "@pstdio/ui";
import { sidePanelAlignments, sidePanelBubbleInset } from "./use-side-panel-position";

interface SidePanelDropTargetsProps {
  alignment?: (typeof sidePanelAlignments)[number];
  bottom: string;
  surface?: "bubble" | "panel";
}

export const SidePanelDropTargets = (props: SidePanelDropTargetsProps) => {
  const { alignment, bottom, surface = "panel" } = props;
  if (!alignment) return null;
  const inset = surface === "bubble" ? sidePanelBubbleInset : `${floatingPanelGeometry.inset}px`;
  return (
    <Portal>
      <div
        aria-hidden
        style={{
          display: "flex",
          position: "fixed",
          left: inset,
          right: inset,
          bottom: bottom,
          justifyContent: "space-between",
          zIndex: "1300",
          pointerEvents: "none",
        }}
      >
        {sidePanelAlignments.map((slot) => (
          <div
            key={slot}
            data-side-panel-drop-slot={slot}
            data-drop-surface={surface}
            data-drop-active={slot === alignment || undefined}
            className="workbench-snap-indicator"
          />
        ))}
      </div>
    </Portal>
  );
};
