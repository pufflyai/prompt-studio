import type { PointerEvent as ReactPointerEvent, RefObject } from "react";
import { flushSync } from "react-dom";
import {
  FALLBACK_ROOT_SIZE,
  type getResizableSplitAxis,
  type ResizableSplitSide,
  resolveDraggedPanelSize,
  resolveResizableBounds,
} from "./resizable-split-layout.geometry";

interface ResizeStartHandlerInput {
  axis: ReturnType<typeof getResizableSplitAxis>;
  resizableSide: ResizableSplitSide;
  collapsed: boolean;
  collapsible: boolean;
  reopenOnDrag: boolean;
  resolvedPanelSize: number;
  minSizePx: number;
  maxSizePx?: number;
  contentMinSizePx: number;
  rootRef: RefObject<HTMLDivElement | null>;
  resizablePanelRef: RefObject<HTMLDivElement | null>;
  contentPanelRef: RefObject<HTMLDivElement | null>;
  separatorRef: RefObject<HTMLDivElement | null>;
  cleanupDragRef: RefObject<(() => void) | null>;
  lastSizeRef: RefObject<number>;
  applyPanelSize(size: number): void;
  commitPanelSize(size: number): void;
  setCollapsed(collapsed: boolean): void;
  setDragging(dragging: boolean): void;
  /** A closed divider rejoins the layout once its panel starts to open. */
  setOpening(opening: boolean): void;
  onReopenPreview?(): (() => void) | undefined;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const getElementSize = (element: HTMLDivElement | null, dimension: "width" | "height") =>
  element?.getBoundingClientRect()[dimension] ?? 0;

export const createResizeStartHandler = (input: ResizeStartHandlerInput) => {
  const {
    axis,
    resizableSide,
    collapsed,
    collapsible,
    reopenOnDrag,
    resolvedPanelSize,
    minSizePx,
    maxSizePx,
    contentMinSizePx,
    rootRef,
    resizablePanelRef,
    contentPanelRef,
    separatorRef,
    cleanupDragRef,
    lastSizeRef,
    applyPanelSize,
    commitPanelSize,
    setCollapsed,
    setDragging,
    setOpening,
    onReopenPreview,
  } = input;
  return (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (collapsed && !reopenOnDrag) || cleanupDragRef.current) return;

    const resizeHandle = event.currentTarget;
    const pointerId = event.pointerId;
    const bounds = resolveResizableBounds({
      rootSize: getElementSize(rootRef.current, axis.dimension),
      fallbackRootSize: FALLBACK_ROOT_SIZE[axis.dimension],
      minSize: minSizePx,
      maxSize: maxSizePx,
      contentMinSize: contentMinSizePx,
      separatorSize: getElementSize(separatorRef.current, axis.dimension),
    });
    if (collapsed && bounds.maxSize === 0) return;
    event.preventDefault();

    const startPointer = event[axis.pointerCoordinate];
    const startSize = collapsed ? 0 : getElementSize(resizablePanelRef.current, axis.dimension) || lastSizeRef.current;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    let nextSize = startSize === 0 ? 0 : clamp(startSize, bounds.minSize, bounds.maxSize);
    let previewSize = startSize;
    let nextCollapsed = collapsed;
    let animationFrame = 0;
    let moved = false;
    let revealPreview = onReopenPreview;
    let hidePreview: (() => void) | undefined;
    let opening = false;

    const setDraggingPanelState = (value: string) => {
      if (resizablePanelRef.current) resizablePanelRef.current.style.pointerEvents = value;
      if (contentPanelRef.current) contentPanelRef.current.style.pointerEvents = value;
    };

    const schedulePanelSize = () => {
      if (animationFrame) return;

      animationFrame = window.requestAnimationFrame(() => {
        animationFrame = 0;
        applyPanelSize(previewSize);
        if (collapsed && previewSize > 0 && !opening) {
          opening = true;
          setOpening(true);
        }
        if (collapsed && previewSize > 0 && revealPreview) {
          hidePreview = revealPreview();
          revealPreview = undefined;
        }
      });
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;

      moved ||= moveEvent[axis.pointerCoordinate] !== startPointer;
      const result = resolveDraggedPanelSize({
        side: resizableSide,
        startSize,
        pointerDelta: moveEvent[axis.pointerCoordinate] - startPointer,
        minSize: bounds.minSize,
        maxSize: bounds.maxSize,
        collapsible: collapsible || collapsed,
      });
      nextCollapsed = result.collapsed;
      nextSize = result.size;
      previewSize = collapsed && nextCollapsed ? clamp(result.rawSize, 0, bounds.maxSize) : nextSize;
      schedulePanelSize();
    };

    const cleanup = () => {
      hidePreview?.();
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("pointercancel", handlePointerEnd);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("keydown", handleKeyDown, true);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      if (resizeHandle.hasPointerCapture(pointerId)) resizeHandle.releasePointerCapture(pointerId);
      setDraggingPanelState("");
      if (animationFrame) {
        window.cancelAnimationFrame(animationFrame);
        animationFrame = 0;
      }
      cleanupDragRef.current = null;
    };

    const finish = (commit: boolean) => {
      cleanup();
      if (!moved || !commit || (collapsed && nextCollapsed)) {
        flushSync(() => {
          setDragging(false);
          setOpening(false);
        });
        rootRef.current?.getBoundingClientRect();
        applyPanelSize(resolvedPanelSize);
        return;
      }
      if (nextCollapsed) {
        // Settle the final drag geometry before restoring programmatic transitions.
        applyPanelSize(0);
        flushSync(() => setCollapsed(true));
        resizablePanelRef.current?.getBoundingClientRect();
      } else {
        if (collapsed) setCollapsed(false);
        commitPanelSize(nextSize);
      }
      setDragging(false);
      setOpening(false);
    };

    const handlePointerEnd = (endEvent: PointerEvent) => {
      if (endEvent.pointerId === pointerId) finish(endEvent.type === "pointerup" || !collapsed);
    };
    const handleBlur = () => finish(!collapsed);
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      finish(false);
    };

    resizeHandle.setPointerCapture(pointerId);
    cleanupDragRef.current = cleanup;
    document.body.style.cursor = axis.cursor;
    document.body.style.userSelect = "none";
    setDraggingPanelState("none");
    // Disabling the transition must keep its current size and the saved target.
    rootRef.current?.style.setProperty("--split-size", `${startSize}px`);
    setDragging(true);
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("pointercancel", handlePointerEnd);
    window.addEventListener("blur", handleBlur, { once: true });
    window.addEventListener("keydown", handleKeyDown, true);
  };
};
