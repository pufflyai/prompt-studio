/** @jsxImportSource @emotion/react */
import { createResizableController, Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable";
import { type ReactNode, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { separator, split } from "./styles";
import type { TabDockEdge } from "./tab-destination";

// Docking needs 200px for navigation, 320px each for Main and Side, and 16px for gutters and insets.
const stackedQuery = "(max-width: 856px)";
const subscribeToWidth = (onChange: () => void) => {
  const query = window.matchMedia(stackedQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
export const useStackedWorkbench = () =>
  useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(stackedQuery).matches,
    () => false,
  );

interface SplitProps {
  boundary: string;
  tabEdges?: readonly string[];
  highlightedEdge?: TabDockEdge;
  label: string;
  handle: string;
  primary: ReactNode;
  secondary: ReactNode;
  defaultSize: `${number}px`;
  minSize: `${number}px`;
  maxSize?: `${number}px`;
  onSizeChange?: (pixels: number) => void;
  visible: boolean;
  tabCount?: number;
  onEmpty: () => void;
  collapsible?: boolean;
  resizable?: boolean;
  hideHandle?: boolean;
  onVisibleChange: (open: boolean) => void;
  position?: "before" | "after";
  orientation?: "horizontal" | "vertical";
}

export const WorkbenchSplit = ({
  boundary,
  tabEdges,
  highlightedEdge,
  label,
  handle,
  primary,
  secondary,
  defaultSize,
  minSize,
  maxSize,
  onSizeChange,
  visible,
  tabCount,
  onEmpty,
  collapsible = true,
  resizable = true,
  hideHandle,
  onVisibleChange,
  position = "after",
  orientation = "horizontal",
}: SplitProps) => {
  const [controller] = useState(createResizableController);
  const previousCount = useRef(tabCount);
  useLayoutEffect(() => {
    const hadTabs = (previousCount.current ?? 0) > 0;
    previousCount.current = tabCount;
    if (hadTabs && tabCount === 0) onEmpty();
  }, [tabCount, onEmpty]);
  const ahead = position === "before";
  const index = ahead ? 0 : 1;
  const dockId = useId();
  const dockRef = useRef<HTMLDivElement>(null);
  const tracksSize = Boolean(onSizeChange);
  const [initialLayout] = useState(() => {
    if (visible) return undefined;
    return ahead ? [0, 100] : [100, 0];
  });

  useLayoutEffect(() => {
    if (!visible) controller.collapse(dockId);
    else if (tracksSize) controller.resize(dockId, defaultSize);
    else controller.expand(dockId);
  }, [controller, dockId, visible, tracksSize, defaultSize]);

  const extra = (
    <ResizablePanel
      ref={dockRef}
      key="extra"
      id={dockId}
      inert={!visible}
      aria-hidden={!visible || undefined}
      data-dock-content=""
      collapsible={collapsible || !visible}
      minSize={minSize}
      maxSize={maxSize}
      defaultSize={defaultSize}
    >
      {secondary}
    </ResizablePanel>
  );
  const divider = (
    <ResizableHandle
      key={position}
      disabled={!resizable}
      style={hideHandle ? { display: "none" } : undefined}
      onKeyDownCapture={(event) => {
        if (!resizable || hideHandle || (event.key !== "Home" && event.key !== "End")) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === "Home") {
          if (collapsible) onVisibleChange(false);
          else controller.resize(dockId, minSize, { reason: "step-key" });
        } else if (!visible) onVisibleChange(true);
        else controller.resize(dockId, maxSize ?? 100, { reason: "step-key" });
      }}
      aria-label={handle}
      data-closed={!visible || undefined}
      data-position={position}
      css={separator}
    >
      {resizable && !hideHandle && (
        <>
          <span aria-hidden="true" data-part="grip">
            <i />
            <i />
            <i />
          </span>
          <span aria-hidden="true" data-part="bar" />
        </>
      )}
    </ResizableHandle>
  );
  return (
    <Resizable
      css={split}
      data-dock-boundary={boundary}
      data-dock-open={visible}
      data-tab-dock-edges={tabEdges?.length ? tabEdges.join(" ") : undefined}
      data-tab-drop-edge={highlightedEdge}
      aria-label={label}
      orientation={orientation}
      controller={controller}
      defaultLayout={initialLayout}
      onLayoutCommit={(layout, details) => {
        if (!onSizeChange || (details.reason !== "drag" && details.reason !== "step-key") || !layout[index]) return;
        requestAnimationFrame(() => {
          const bounds = dockRef.current?.getBoundingClientRect();
          const pixels = bounds && Math.round(orientation === "horizontal" ? bounds.width : bounds.height);
          if (pixels) onSizeChange(pixels);
        });
      }}
      onLayoutChange={(next, details) => {
        // Controlled visibility writes can run while the primitive is reconciling a new panel order.
        if (details.reason === "imperative" || details.reason === "resize") return;
        const open = next[index] > 0;
        if (open !== visible) onVisibleChange(open);
      }}
    >
      {ahead && extra}
      {ahead && divider}
      <ResizablePanel key="primary" minSize={orientation === "vertical" ? "240px" : "320px"}>
        {primary}
      </ResizablePanel>
      {!ahead && divider}
      {!ahead && extra}
    </Resizable>
  );
};
