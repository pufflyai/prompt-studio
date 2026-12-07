/** @jsxImportSource @emotion/react */
import { createResizableController, Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable";
import { type ReactNode, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { PixelResizeHandle } from "./pixel-resize-handle";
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

export const WorkbenchResizeHandle = ({
  label,
  position,
  closed,
  disabled,
  hidden,
}: {
  label: string;
  position?: "before" | "after";
  closed?: boolean;
  disabled?: boolean;
  hidden?: boolean;
}) => (
  <ResizableHandle
    disabled={disabled}
    style={hidden ? { display: "none" } : undefined}
    aria-label={label}
    data-closed={closed || undefined}
    data-position={position}
    css={separator}
  >
    {!disabled && !hidden && (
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

export const WorkbenchSectionSplit = ({
  label,
  handle,
  primary,
  secondary,
  secondarySize = 40,
}: {
  label: string;
  handle: string;
  primary: ReactNode;
  secondary: ReactNode;
  secondarySize?: number;
}) => {
  const [layout, setLayout] = useState<number[]>();
  return (
    <Resizable
      css={split}
      aria-label={label}
      orientation="vertical"
      layout={layout ?? [100 - secondarySize, secondarySize]}
      onLayoutChange={(next, { reason }) => {
        // A temporary viewport constraint must not overwrite the user's proportions.
        if (reason !== "resize") setLayout(next);
      }}
    >
      <ResizablePanel minSize="72px">{primary}</ResizablePanel>
      <WorkbenchResizeHandle label={handle} />
      <ResizablePanel minSize="72px">{secondary}</ResizablePanel>
    </Resizable>
  );
};

interface SplitProps {
  boundary: string;
  previewing?: boolean;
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
  previewing,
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
  const tracksSize = Boolean(onSizeChange);
  const group = useRef<HTMLDivElement>(null);
  const [startsAhead] = useState(ahead);
  const keepsPanelOrder = tracksSize || (typeof HTMLElement !== "undefined" && "moveBefore" in HTMLElement.prototype);
  // Keep the live panel nodes connected as the divider reverses.
  useLayoutEffect(() => {
    const root = group.current;
    if (!keepsPanelOrder || !root) return;
    const dock = root.querySelector<HTMLElement>(":scope > [data-dock-content]");
    const primary = root.querySelector<HTMLElement>(':scope > [data-slot="resizable-panel"]:not([data-dock-content])');
    if (!dock || !primary) return;
    const first = ahead ? dock : primary;
    const last = ahead ? primary : dock;
    const move = (element: HTMLElement, before: Element | null) => {
      if (root.moveBefore) root.moveBefore(element, before);
      else root.insertBefore(element, before);
    };
    if (root.firstElementChild !== first) move(first, root.firstElementChild);
    if (root.lastElementChild !== last) move(last, null);
  }, [keepsPanelOrder, ahead]);
  const renderAhead = keepsPanelOrder ? startsAhead : ahead;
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
  const grip = resizable && !hideHandle && (
    <>
      <span aria-hidden="true" data-part="grip">
        <i />
        <i />
        <i />
      </span>
      <span aria-hidden="true" data-part="bar" />
    </>
  );

  const divider = onSizeChange ? (
    <PixelResizeHandle
      dockId={dockId}
      label={handle}
      horizontal={orientation === "horizontal"}
      before={ahead}
      size={parseFloat(defaultSize)}
      minimum={parseFloat(minSize)}
      maximum={maxSize && parseFloat(maxSize)}
      visible={visible}
      collapsible={collapsible}
      disabled={!resizable}
      hidden={hideHandle}
      onSizeChange={onSizeChange}
      onVisibleChange={onVisibleChange}
    >
      {grip}
    </PixelResizeHandle>
  ) : (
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
      {grip}
    </ResizableHandle>
  );
  return (
    <Resizable
      ref={group}
      css={split}
      data-pixel-dock={tracksSize || undefined}
      data-dock-boundary={boundary}
      data-dock-open={visible}
      data-tab-dock-edges={tabEdges?.length ? tabEdges.join(" ") : undefined}
      data-tab-drop-edge={highlightedEdge}
      aria-label={label}
      orientation={orientation}
      controller={controller}
      defaultLayout={initialLayout}
      onLayoutChange={(next, details) => {
        // Controlled visibility writes can run while the primitive is reconciling a new panel order.
        if (tracksSize || previewing || details.reason === "imperative" || details.reason === "resize") return;
        const open = next[index] > 0;
        if (open !== visible) onVisibleChange(open);
      }}
    >
      {renderAhead && extra}
      {renderAhead && divider}
      <ResizablePanel key="primary" minSize={orientation === "vertical" ? "240px" : "320px"}>
        {primary}
      </ResizablePanel>
      {!renderAhead && divider}
      {!renderAhead && extra}
    </Resizable>
  );
};
