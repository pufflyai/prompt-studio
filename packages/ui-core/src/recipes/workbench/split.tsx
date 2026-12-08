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
  tabPreviewEdge?: TabDockEdge;
  committedOpen?: boolean;
  label: string;
  handle: string;
  primary: ReactNode;
  secondary: ReactNode;
  defaultSize: `${number}px`;
  minSize: `${number}px`;
  maxSize?: `${number}px`;
  visible: boolean;
  tabCount?: number;
  onEmpty: () => void;
  collapsible?: boolean;
  resizable?: boolean;
  hideHandle?: boolean;
  previewing?: boolean;
  onVisibleChange: (open: boolean) => void;
  position?: "before" | "after";
  orientation?: "horizontal" | "vertical";
}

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

export const WorkbenchSplit = ({
  boundary,
  tabEdges,
  tabPreviewEdge,
  label,
  handle,
  primary,
  secondary,
  defaultSize,
  minSize,
  maxSize,
  visible,
  committedOpen = visible,
  tabCount,
  onEmpty,
  collapsible = true,
  resizable = true,
  hideHandle,
  previewing,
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
  const [initialLayout] = useState(() => {
    if (visible) return undefined;
    return ahead ? [0, 100] : [100, 0];
  });

  const root = useRef<HTMLDivElement>(null);
  const primaryPanel = useRef<HTMLDivElement>(null);
  const extraPanel = useRef<HTMLDivElement>(null);
  const connectedMoves = typeof HTMLElement !== "undefined" && "moveBefore" in HTMLElement.prototype;
  useLayoutEffect(() => {
    const group = root.current;
    const first = ahead ? extraPanel.current : primaryPanel.current;
    const last = ahead ? primaryPanel.current : extraPanel.current;
    if (!connectedMoves || !group || !first || !last) return;
    // Keep both live views connected when the split reverses.
    if (group.firstElementChild !== first) group.moveBefore(first, group.firstElementChild);
    if (group.lastElementChild !== last) group.moveBefore(last, null);
  }, [ahead, connectedMoves]);

  useLayoutEffect(() => {
    if (visible) controller.expand(dockId);
    else controller.collapse(dockId);
  }, [controller, dockId, visible]);

  const extra = (
    <ResizablePanel
      key="extra"
      id={dockId}
      ref={extraPanel}
      inert={!visible}
      aria-hidden={!visible || undefined}
      style={!visible ? { visibility: "hidden" } : undefined}
      collapsible={collapsible || !visible}
      minSize={minSize}
      maxSize={maxSize}
      defaultSize={defaultSize}
    >
      {secondary}
    </ResizablePanel>
  );
  const divider = (
    <WorkbenchResizeHandle
      key={position}
      disabled={!resizable}
      hidden={hideHandle}
      label={handle}
      closed={!visible}
      position={position}
    />
  );
  const mainPanel = (
    <ResizablePanel key="primary" ref={primaryPanel} minSize={orientation === "vertical" ? "240px" : "320px"}>
      {primary}
    </ResizablePanel>
  );
  const extraFirst = ahead && !connectedMoves;
  return (
    <Resizable
      ref={root}
      css={split}
      data-dock-boundary={boundary}
      data-tab-dock-edges={tabEdges?.length ? tabEdges.join(" ") : undefined}
      data-tab-dock-open={committedOpen || undefined}
      data-tab-preview-edge={tabPreviewEdge}
      aria-label={label}
      orientation={orientation}
      controller={controller}
      defaultLayout={initialLayout}
      onLayoutChange={(next, details) => {
        // Controlled visibility writes can run while the primitive is reconciling a new panel order.
        if (previewing || details.reason === "imperative") return;
        const open = next[index] > 0;
        if (open !== visible) onVisibleChange(open);
      }}
    >
      {extraFirst ? extra : mainPanel}
      {divider}
      {extraFirst ? mainPanel : extra}
    </Resizable>
  );
};
