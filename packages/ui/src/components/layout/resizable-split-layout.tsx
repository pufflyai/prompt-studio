import {
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  FALLBACK_ROOT_SIZE,
  getResizableSplitAxis,
  type ResizableSplitSide,
  resolveResizableBounds,
} from "@/components/layout/resizable-split-layout.geometry";
import type { ResizableSplitSeparator } from "@/components/layout/resizable-split-layout.handle";
import { ResizableSplitPanels } from "@/components/layout/resizable-split-layout.panels";
import { type PanelDimension, useResizableSplitRootSize } from "@/components/layout/resizable-split-layout.root-size";
import { createResizeStartHandler } from "./resizable-split-layout.drag";
import { createResizeKeyDownHandler } from "./resizable-split-layout.keyboard";

import "./resizable-split-layout.css";

type Layout = "split" | "stacked" | "stacked-reverse" | "content";
const breakpoints = {
  sm: "(min-width: 30rem)",
  md: "(min-width: 48rem)",
  lg: "(min-width: 62rem)",
  xl: "(min-width: 80rem)",
  "2xl": "(min-width: 96rem)",
  "3xl": "(min-width: 160rem)",
  "4xl": "(min-width: 240rem)",
} as const;
type Breakpoint = keyof typeof breakpoints;
type ResponsiveLayout = Layout | Partial<Record<"base" | Breakpoint, Layout>>;

const useResponsiveLayout = (layout: ResponsiveLayout) => {
  const base = typeof layout === "string" ? layout : (layout.base ?? "split");
  const queries = useCallback(
    () =>
      typeof layout === "string" || typeof window === "undefined" || typeof window.matchMedia !== "function"
        ? []
        : (Object.keys(breakpoints) as Breakpoint[]).flatMap((key) => {
            const value = layout[key];
            return value ? [{ value, query: window.matchMedia(breakpoints[key]) }] : [];
          }),
    [layout],
  );
  return useSyncExternalStore(
    useCallback(
      (onChange) => {
        const media = queries();
        for (const { query } of media) query.addEventListener("change", onChange);
        return () => {
          for (const { query } of media) query.removeEventListener("change", onChange);
        };
      },
      [queries],
    ),
    () => queries().findLast(({ query }) => query.matches)?.value ?? base,
    () => base,
  );
};

const length = (value: string | number | undefined) => (value === "full" ? "100%" : value);

interface ResizableSplitLayoutProps extends Omit<HTMLAttributes<HTMLDivElement>, "children" | "onResize"> {
  resizablePanel: ReactNode;
  contentPanel: ReactNode;
  resizableSide?: ResizableSplitSide;
  defaultSizePx?: number;
  minSizePx?: number;
  maxSizePx?: number;
  contentMinSizePx?: number;
  collapsed?: boolean;
  collapsible?: boolean;
  /** Keep the divider available so it can be dragged inward from the closed edge. */
  reopenOnDrag?: boolean;
  resizable?: boolean;
  resizeLabel?: string;
  separator?: ResizableSplitSeparator;
  layout?: ResponsiveLayout;
  flex?: CSSProperties["flex"];
  position?: CSSProperties["position"];
  inset?: CSSProperties["inset"];
  h?: CSSProperties["height"];
  height?: CSSProperties["height"];
  w?: CSSProperties["width"];
  width?: CSSProperties["width"];
  minH?: CSSProperties["minHeight"];
  minW?: CSSProperties["minWidth"];
  onSizeChange?: (size: number) => void;
  onCollapsedChange?: (collapsed: boolean) => void;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const getElementSize = (element: HTMLDivElement | null, dimension: PanelDimension) =>
  element?.getBoundingClientRect()[dimension] ?? 0;

export const ResizableSplitLayout = (props: ResizableSplitLayoutProps) => {
  const {
    resizablePanel,
    contentPanel,
    resizableSide = "left",
    defaultSizePx = 240,
    minSizePx = 200,
    maxSizePx,
    contentMinSizePx = 0,
    collapsed: controlledCollapsed,
    collapsible = true,
    reopenOnDrag = false,
    resizable = true,
    resizeLabel = "Resize panel",
    separator = "gap",
    layout = "split",
    onSizeChange,
    onCollapsedChange,
    className,
    style,
    flex,
    position,
    inset,
    h,
    height,
    w,
    width,
    minH,
    minW,
    ...rest
  } = props;
  const axis = getResizableSplitAxis(resizableSide);
  const orientation = axis.dimension === "width" ? "horizontal" : "vertical";
  const resolvedLayout = useResponsiveLayout(layout);
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const resizablePanelRef = useRef<HTMLDivElement>(null);
  const contentPanelRef = useRef<HTMLDivElement>(null);
  const separatorRef = useRef<HTMLDivElement>(null);
  const cleanupDragRef = useRef<(() => void) | null>(null);
  const { rootSize, separatorSize } = useResizableSplitRootSize(rootRef, separatorRef, axis.dimension);
  const lastSizeRef = useRef(defaultSizePx);
  const [panelSize, setPanelSize] = useState(defaultSizePx);
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const collapsed = controlledCollapsed ?? internalCollapsed;
  const bounds = resolveResizableBounds({
    rootSize,
    fallbackRootSize: FALLBACK_ROOT_SIZE[axis.dimension],
    minSize: minSizePx,
    maxSize: maxSizePx,
    contentMinSize: contentMinSizePx,
    separatorSize,
  });
  const resolvedPanelSize = collapsed ? 0 : clamp(panelSize, bounds.minSize, bounds.maxSize);
  const contentPanelId = `${id}-content`;
  const resizablePanelId = `${id}-resizable`;
  const sizeStyle = {
    flex,
    position,
    inset,
    height: length(height ?? h),
    width: length(width ?? w),
    minHeight: length(minH),
    minWidth: length(minW),
    ...style,
    "--split-size": `${resolvedPanelSize}px`,
    "--split-stored-size": `${clamp(panelSize, bounds.minSize, bounds.maxSize)}px`,
  };

  useEffect(() => {
    lastSizeRef.current = defaultSizePx;
    setPanelSize(defaultSizePx);
  }, [defaultSizePx]);

  useEffect(() => () => cleanupDragRef.current?.(), []);

  const applyPanelSize = (size: number) => {
    // Keep the retained size owned by React so dragging closed cannot overwrite it.
    rootRef.current?.style.setProperty("--split-size", `${size}px`);
  };

  const commitPanelSize = (size: number) => {
    const nextBounds = resolveResizableBounds({
      rootSize: getElementSize(rootRef.current, axis.dimension),
      fallbackRootSize: FALLBACK_ROOT_SIZE[axis.dimension],
      minSize: minSizePx,
      maxSize: maxSizePx,
      contentMinSize: contentMinSizePx,
      separatorSize: getElementSize(separatorRef.current, axis.dimension),
    });
    const nextSize = clamp(size, nextBounds.minSize, nextBounds.maxSize);

    lastSizeRef.current = nextSize;
    setPanelSize(nextSize);
    applyPanelSize(nextSize);
    onSizeChange?.(nextSize);
  };

  const setCollapsed = (nextCollapsed: boolean) => {
    if (controlledCollapsed === undefined) {
      setInternalCollapsed(nextCollapsed);
    }

    onCollapsedChange?.(nextCollapsed);
  };

  const handleResizeStart = createResizeStartHandler({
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
  });

  const handleCollapse = () => {
    if (collapsible) setCollapsed(true);
  };

  const handleResizeKeyDown = createResizeKeyDownHandler({
    dimension: axis.dimension,
    deltaDirection: axis.deltaDirection,
    collapsed,
    collapsible,
    reopenOnDrag,
    minSize: bounds.minSize,
    maxSize: bounds.maxSize,
    getSize: () => lastSizeRef.current,
    setCollapsed,
    commitSize: commitPanelSize,
  });

  return (
    <div
      ref={rootRef}
      className={className ? `pstdio-resizable-split ${className}` : "pstdio-resizable-split"}
      {...rest}
      style={sizeStyle}
      data-split-layout={resolvedLayout}
      data-split-orientation={orientation}
      data-collapsed={collapsed}
      data-dragging={dragging}
    >
      <ResizableSplitPanels
        resizable={resizable}
        axis={axis}
        bounds={bounds}
        collapsed={collapsed}
        collapsible={collapsible}
        reopenOnDrag={reopenOnDrag}
        contentPanel={contentPanel}
        contentPanelId={contentPanelId}
        contentPanelRef={contentPanelRef}
        resizablePanel={resizablePanel}
        resizablePanelId={resizablePanelId}
        resizablePanelRef={resizablePanelRef}
        rootRef={rootRef}
        dragging={dragging}
        resizeLabel={resizeLabel}
        resolvedPanelSize={resolvedPanelSize}
        separator={separator}
        separatorRef={separatorRef}
        onCollapse={handleCollapse}
        onResizeKeyDown={handleResizeKeyDown}
        onResizeStart={handleResizeStart}
      />
    </div>
  );
};
