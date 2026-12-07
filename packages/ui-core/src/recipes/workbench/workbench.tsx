/** @jsxImportSource @emotion/react */
import { type KeyboardEvent, type MouseEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  type DockId,
  defaults,
  opposite,
  useDockLayout,
  useDockSizes,
  visiblePosition,
  type WorkbenchDock,
} from "./dock-layout";
import { type DockPosition, panelDragHandle, usePanelDocking, type WorkbenchRegionId } from "./docking";
import { FloatingPanel } from "./floating-panel";
import { FloatingPlacementActions, SidePanelBubble, SnapIndicators, useFloatingPlacement } from "./floating-placement";
import { DockPositionContext, type WorkbenchMode } from "./mode";
import { useStackedWorkbench, WorkbenchSplit } from "./split";
import type { WorkbenchTabDestination } from "./tab-destination";

export interface WorkbenchProps {
  main: ReactNode;
  tabDrop?: WorkbenchTabDestination;
  /** Integrate a host-owned tab drag system at the dock boundary. */
  renderDockBoundary?: (id: DockId, split: ReactNode) => ReactNode;
  mode?: WorkbenchMode;
  /** Present Main alone when the active mode permits fullscreen. */
  fullscreen?: boolean;
  navigation?: WorkbenchDock;
  side?: WorkbenchDock;
  bottom?: WorkbenchDock;
  activity?: WorkbenchDock;
  status?: ReactNode;
  label?: string;
}

const panelMenuTarget = (event: MouseEvent | KeyboardEvent, root: HTMLElement | null) => {
  const target = event.target;
  if (event.defaultPrevented || !(target instanceof Element) || target.closest("[data-core-workbench]") !== root)
    return;
  const anchor = panelDragHandle(target);
  if (!anchor) return;
  const id = anchor.closest<HTMLElement>("[data-dock-region]")?.dataset.dockRegion as WorkbenchRegionId | undefined;
  if (id) return { id, anchor };
};

const useSidePanelHost = (isFloating: boolean, hasSide: boolean) => {
  const [sideHost] = useState(() => {
    if (typeof document === "undefined") return null;
    const host = document.createElement("div");
    host.style.height = "100%";
    return host;
  });
  const attachedSlot = useRef<HTMLDivElement>(null);
  const floatingSlot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slot = isFloating ? floatingSlot.current : attachedSlot.current;
    if (!hasSide || !sideHost || !slot || slot === sideHost.parentNode) return;
    // Atomic moves preserve iframe documents and focus when the browser supports them.
    if (slot.moveBefore && sideHost.isConnected) slot.moveBefore(sideHost, null);
    else slot.append(sideHost);
  }, [isFloating, hasSide, sideHost]);
  return { sideHost, attachedSlot, floatingSlot };
};

const closedHandleOffsets = (
  { position, visible, splitPolicy }: Pick<ReturnType<typeof useDockLayout>, "position" | "visible" | "splitPolicy">,
  stacked: boolean,
) => {
  // Closed handles share the boundary with Main. Give each visible handle on the
  // same edge its own hit area without changing the size of the primary content.
  const closedOffsets = new Map<DockId, number>();
  const edgeCounts = new Map<DockPosition, number>();
  for (const id of ["activity", "navigation", "side", "bottom"] as const) {
    const edge = visiblePosition(position(id), stacked && id !== "activity");
    if (splitPolicy(id).hideHandle) continue;
    if (visible(id)) {
      edgeCounts.delete(edge);
    } else {
      const count = edgeCounts.get(edge) ?? 0;
      closedOffsets.set(id, count);
      edgeCounts.set(edge, count + 1);
    }
  }
  return closedOffsets;
};

export const Workbench = ({
  main,
  tabDrop,
  renderDockBoundary,
  mode,
  fullscreen,
  navigation,
  side,
  bottom,
  activity,
  status,
  label = "Workbench",
}: WorkbenchProps) => {
  const docks = { navigation, side, bottom, activity };
  const stacked = useStackedWorkbench();
  const dimensions = useDockSizes();
  const [floatingSize, setFloatingSize] = useState<{ width: number; height: number }>();
  const placement = useFloatingPlacement();
  const attachedEdge = useRef<DockPosition>("right");
  const slotStyle = { height: "100%", minHeight: 0 };
  const {
    settings,
    position,
    presented,
    visible,
    destinations,
    setPosition,
    setVisible,
    onSplitVisibility,
    splitPolicy,
  } = useDockLayout(docks, mode, fullscreen);
  const movePanel = (region: WorkbenchRegionId, edge: DockPosition, point?: { x: number; y: number }) => {
    if (edge === "floating" && point) placement.moveFreely(point);
    setPosition(region === "main" ? "bottom" : region, region === "main" ? opposite(edge) : edge);
  };
  const drag = usePanelDocking(destinations, movePanel, mode);
  const sidePosition = position("side");
  const isFloating = sidePosition === "floating";
  const { sideHost, attachedSlot, floatingSlot } = useSidePanelHost(isFloating, Boolean(side));
  const closedOffsets = closedHandleOffsets({ position, visible, splitPolicy }, stacked);
  const docked = (id: DockId, primary: ReactNode) => {
    // Keep the primary subtree mounted when a page adds or removes an optional dock.
    const dock: WorkbenchDock = docks[id] ?? { label: id, content: null };
    const edge = position(id);
    const horizontal = edge === "left" || edge === "right";
    const narrow = stacked && horizontal && id !== "activity";
    const open = visible(id);
    let content = docks[id] && drag.wrap(id, dock.label, dock.content);
    if (id === "side") content = <div ref={attachedSlot} style={slotStyle} />;
    const split = (
      <WorkbenchSplit
        boundary={id}
        closedOffset={closedOffsets.get(id)}
        highlightedEdge={tabDrop?.pane === id ? tabDrop.edge : undefined}
        {...splitPolicy(id)}
        label={`Layout for ${dock.label}`}
        handle={`Resize ${dock.label}`}
        position={edge === "left" || edge === "top" ? "before" : "after"}
        orientation={horizontal && !narrow ? "horizontal" : "vertical"}
        {...dimensions(dock, id, narrow)}
        onEmpty={() => setVisible(id, false)}
        visible={open && edge !== "floating"}
        onVisibleChange={(next) => onSplitVisibility(id, next)}
        primary={primary}
        secondary={content}
      />
    );
    return renderDockBoundary ? renderDockBoundary(id, split) : split;
  };
  const width = side?.floatingWidth ?? 448;
  useLayoutEffect(() => {
    if (!isFloating) attachedEdge.current = sidePosition;
  }, [isFloating, sidePosition]);
  const sidePositions: readonly DockPosition[] = side?.positions ?? defaults.side.positions;
  const canFloat =
    side &&
    !presented &&
    settings("side").movable !== false &&
    settings("side").floatable !== false &&
    sidePositions.includes("floating");
  const showBubble =
    canFloat &&
    settings("side").canOpen !== false &&
    settings("side").canClose !== false &&
    side.bubble !== false &&
    !visible("side");
  const openBubble = () => {
    setVisible("side", true);
    setPosition("side", "floating");
    requestAnimationFrame(() =>
      placement.panel.current?.querySelector<HTMLButtonElement>("[data-move-panel]")?.focus({ preventScroll: true }),
    );
  };
  const floating = isFloating && visible("side");
  const previouslyFloating = useRef(false);
  useLayoutEffect(() => {
    if (previouslyFloating.current && showBubble) placement.bubble.current?.focus({ preventScroll: true });
    previouslyFloating.current = floating;
  }, [floating, showBubble, placement.bubble]);
  const reattach = () => {
    const edge = sidePositions.includes(attachedEdge.current)
      ? attachedEdge.current
      : sidePositions.find((p) => p !== "floating");
    if (edge) setPosition("side", edge);
  };
  const [menuRegion, setMenuRegion] = useState<WorkbenchRegionId | "bubble">("bubble");
  const actionsFor = (id: WorkbenchRegionId) => {
    const actions = destinations(id)
      .filter((edge) => edge !== "floating")
      .map((edge) => ({
        label: `Dock ${edge}`,
        run: () => movePanel(id, edge),
      }));
    if (
      id !== "main" &&
      settings(id).canClose !== false &&
      (docks[id]?.onVisibleChange || docks[id]?.collapsible !== false)
    ) {
      actions.push({ label: "Close panel", run: () => setVisible(id, false) });
    }
    return actions;
  };
  const openMenu = (event: MouseEvent | KeyboardEvent) => {
    const target = panelMenuTarget(event, drag.root.current);
    if (!target) return;
    const { id, anchor } = target;
    if (!actionsFor(id).length && !(id === "side" && canFloat)) return;
    event.preventDefault();
    setMenuRegion(id);
    void placement.menu.open({ anchor, event: event.nativeEvent, focus: "first" });
  };
  return (
    <DockPositionContext.Provider
      value={{
        activity: position("activity"),
        side: visiblePosition(sidePosition, stacked),
        navigation: visiblePosition(position("navigation"), stacked),
        bottom: visiblePosition(position("bottom"), stacked),
      }}
    >
      <section
        aria-label={label}
        data-core-workbench
        ref={drag.root}
        onPointerDownCapture={(event) => {
          const target = event.target;
          const panel = placement.panel.current;
          if (floating && panel && target instanceof Element && panel.contains(target)) {
            if (canFloat && target.closest("[data-move-panel=side]")) placement.drag(event, panel, "panel");
            return;
          }
          drag.pointer(event);
        }}
        onContextMenu={openMenu}
        onKeyDown={(event) => {
          if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) return openMenu(event);
          if (floating && (event.target as Element).closest("[data-move-panel=side]")) placement.keyboard(event);
        }}
        css={layoutStyle}
      >
        <div css={{ position: "relative", minWidth: 0, minHeight: 0 }}>
          {docked(
            "activity",
            docked("navigation", docked("side", docked("bottom", drag.wrap("main", "Main panel", main)))),
          )}
          {side && (
            <FloatingPanel
              visible={floating}
              label={side.label}
              width={width}
              minWidth={side.minSize ?? defaults.side.minSize}
              maxWidth={side.maxSize}
              resizable={settings("side").resizable !== false && side.resizable !== false}
              panelRef={placement.panel}
              alignment={placement.alignment}
              origin={placement.origin}
              preview={placement.preview?.surface === "panel" ? placement.preview.point : undefined}
              size={floatingSize}
              onResize={setFloatingSize}
              onMove={placement.moveFreely}
            >
              <div ref={floatingSlot} style={slotStyle} />
            </FloatingPanel>
          )}
          {showBubble && (
            <SidePanelBubble
              placement={placement}
              label={side.label}
              onMenu={() => setMenuRegion("bubble")}
              onOpen={openBubble}
            />
          )}
          <SnapIndicators preview={placement.preview} />
        </div>
        {!presented && status}
        {sideHost && side && createPortal(drag.wrap("side", side.label, side.content), sideHost)}
        <FloatingPlacementActions
          placement={placement}
          actions={menuRegion === "bubble" ? [] : actionsFor(menuRegion)}
          floating={menuRegion === "side" && floating}
          bubble={menuRegion === "bubble"}
          onFloat={menuRegion === "side" && canFloat ? () => setPosition("side", "floating") : undefined}
          onAttach={sidePositions.some((edge) => edge !== "floating") ? reattach : undefined}
        />
        {drag.overlay}
      </section>
    </DockPositionContext.Provider>
  );
};

const layoutStyle = {
  position: "relative",
  isolation: "isolate",
  display: "grid",
  gridTemplateRows: "minmax(0,1fr) auto",
  boxSizing: "border-box",
  height: "100%",
  width: "100%",
  minWidth: 0,
  minHeight: 0,
  overflow: "clip",
} as const;
