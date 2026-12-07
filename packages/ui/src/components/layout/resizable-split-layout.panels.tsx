import type {
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from "react";
import { useLayoutEffect } from "react";
import type { getResizableSplitAxis } from "@/components/layout/resizable-split-layout.geometry";
import { type ResizableSplitSeparator, ResizeHandle } from "@/components/layout/resizable-split-layout.handle";
import { SplitPanelMotionContext } from "./split-panel-motion-context";

interface ResizableSplitPanelsProps {
  axis: ReturnType<typeof getResizableSplitAxis>;
  bounds: { minSize: number; maxSize: number };
  collapsed: boolean;
  collapsible: boolean;
  reopenOnDrag: boolean;
  resizable: boolean;
  contentPanel: ReactNode;
  contentPanelId: string;
  contentPanelRef: RefObject<HTMLDivElement | null>;
  resizablePanel: ReactNode;
  resizablePanelId: string;
  resizablePanelRef: RefObject<HTMLDivElement | null>;
  rootRef: RefObject<HTMLDivElement | null>;
  dragging: boolean;
  resizeLabel: string;
  resolvedPanelSize: number;
  separator: ResizableSplitSeparator;
  separatorRef: RefObject<HTMLDivElement | null>;
  onCollapse: () => void;
  onResizeKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onResizeStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

export const ResizableSplitPanels = (props: ResizableSplitPanelsProps) => {
  const {
    axis,
    bounds,
    collapsed,
    collapsible,
    reopenOnDrag,
    resizable,
    contentPanel,
    contentPanelId,
    contentPanelRef,
    resizablePanel,
    resizablePanelId,
    resizablePanelRef,
    rootRef,
    dragging,
    resizeLabel,
    resolvedPanelSize,
    separator,
    separatorRef,
    onCollapse,
    onResizeKeyDown,
    onResizeStart,
  } = props;
  useLayoutEffect(() => {
    const root = rootRef.current;
    const panel = resizablePanelRef.current;
    const content = contentPanelRef.current;
    const separator = separatorRef.current;
    if (!root || !panel || !content || !separator) return;
    const move = (node: HTMLElement, before: HTMLElement | null) => {
      if (node.nextSibling === before) return;
      if (root.moveBefore) root.moveBefore(node, before);
      // Temporary WebKit fallback: ADR 0053 covers iframe reloads during explicit moves.
      else root.insertBefore(node, before);
    };
    // Keep reading and focus order aligned with placement without resetting connected iframes.
    move(axis.panelFirst ? panel : content, separator);
    move(axis.panelFirst ? content : panel, null);
  });

  const resizablePanelNode = (
    <div
      key="resizable-panel"
      id={resizablePanelId}
      ref={resizablePanelRef}
      className="pstdio-split-resizable-panel"
      data-collapsed={collapsed}
      data-previewing={(collapsed && dragging) || undefined}
      aria-hidden={collapsed ? true : undefined}
      inert={collapsed}
    >
      <div className="pstdio-split-panel-content" data-split-panel-content="">
        <SplitPanelMotionContext value={rootRef}>{resizablePanel}</SplitPanelMotionContext>
      </div>
    </div>
  );
  const contentPanelNode = (
    <div key="content-panel" id={contentPanelId} ref={contentPanelRef} className="pstdio-split-content-panel">
      {contentPanel}
    </div>
  );
  const resizeTrigger = resizable ? (
    <ResizeHandle
      key="resize-handle"
      axis={axis}
      bounds={bounds}
      hidden={collapsed && !reopenOnDrag}
      collapsible={collapsible}
      contentPanelId={contentPanelId}
      resizablePanelId={resizablePanelId}
      dragging={dragging}
      atClosedEdge={collapsed && reopenOnDrag}
      resizeLabel={resizeLabel}
      resolvedPanelSize={resolvedPanelSize}
      separator={separator}
      separatorRef={separatorRef}
      onCollapse={onCollapse}
      onResizeKeyDown={onResizeKeyDown}
      onResizeStart={onResizeStart}
    />
  ) : (
    <div ref={separatorRef} className="pstdio-split-separator" data-separator={separator} aria-hidden="true" />
  );

  // Keep React's child order stable; the layout effect owns state-preserving DOM moves.
  return (
    <>
      {resizablePanelNode}
      {resizeTrigger}
      {contentPanelNode}
    </>
  );
};
