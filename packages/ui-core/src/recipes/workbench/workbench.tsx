/** @jsxImportSource @emotion/react */
import { type KeyboardEvent, type MouseEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  type DockId,
  defaults,
  opposite,
  resolveDockSplits,
  splitSize,
  useDockLayout,
  visiblePosition,
  type WorkbenchDock,
} from "./dock-layout";
import { type DockPosition, panelDragHandle, usePanelDocking, type WorkbenchRegionId } from "./docking";
import { FloatingPanel } from "./floating-panel";
import { FloatingPlacementActions, SidePanelBubble, useFloatingPlacement } from "./floating-placement";
import { DockPositionContext, type WorkbenchMode, type WorkbenchRegionSettings } from "./mode";
import { useStackedWorkbench, WorkbenchSplit } from "./split";
import type { WorkbenchTabDestination } from "./tab-destination";

export interface WorkbenchProps {
  main: ReactNode;
  titleBar?: ReactNode;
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

const ownTarget = (target: EventTarget, root: HTMLElement | null) =>
  target instanceof Element && target.closest("[data-core-workbench]") === root ? target : null;

const panelMenuTarget = (event: MouseEvent | KeyboardEvent, root: HTMLElement | null) => {
  const target = ownTarget(event.target, root);
  if (event.defaultPrevented || !target) return;
  const keyboardPanel = "key" in event && target.matches("[data-move-panel]");
  const anchor = keyboardPanel ? target : panelDragHandle(target);
  if (!anchor) return;
  const region = anchor.closest<HTMLElement>("[data-dock-region]")?.dataset.dockRegion;
  const id = (region ?? (anchor.matches("[data-floating-panel-header]") ? "side" : undefined)) as
    | WorkbenchRegionId
    | undefined;
  if (id) return { id, anchor };
};

const resolveAttachEdge = (positions: readonly DockPosition[], lastEdge: DockPosition, movable?: boolean) => {
  if (movable === false) return;
  const attached = positions.filter((edge) => edge !== "floating");
  return attached.find((edge) => edge === lastEdge) ?? attached[0];
};

const isCloseable = (dock: WorkbenchDock | undefined, settings: WorkbenchRegionSettings) =>
  settings.canClose !== false && (dock?.onVisibleChange || dock?.collapsible !== false);

const permitsFloating = (
  dock: WorkbenchDock | undefined,
  presented: boolean | undefined,
  policy: WorkbenchRegionSettings,
) =>
  Boolean(
    dock &&
      !presented &&
      policy.movable !== false &&
      policy.floatable !== false &&
      (dock.positions ?? defaults.side.positions).includes("floating"),
  );

const launcherLabel = (
  dock: WorkbenchDock | undefined,
  policy: WorkbenchRegionSettings,
  canFloat: boolean,
  visible: boolean,
) => {
  if (canFloat && !visible && policy.canOpen !== false && policy.canClose !== false && dock?.bubble !== false)
    return dock?.label;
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

const usePanelArrangement = (
  docks: Parameters<typeof useDockLayout>[0],
  mode: WorkbenchMode | undefined,
  fullscreen: boolean | undefined,
  stacked: boolean,
  placeFloating: (point: { x: number; y: number }) => void,
) => {
  const layout = useDockLayout(docks, mode, fullscreen);
  const targetDock = (region: WorkbenchRegionId, edge: DockPosition) =>
    region === "main" ? layout.mainTarget(edge) : region;
  const movePanel = (region: WorkbenchRegionId, edge: DockPosition, point?: { x: number; y: number }) => {
    if (edge === "floating" && point) placeFloating(point);
    const dock = targetDock(region, edge);
    if (dock) layout.setPosition(dock, region === "main" && edge !== "floating" ? opposite(edge) : edge);
  };
  const drag = usePanelDocking({
    destinations: layout.destinations,
    currentPosition: layout.position,
    physicalEdge: (id, edge) => visiblePosition(edge, stacked && targetDock(id, edge) !== "activity"),
    commit: movePanel,
    mode,
  });
  const draft = drag.move;
  const movingDock = draft?.target && targetDock(draft.id, draft.target);
  const renderedPosition = (id: DockId) => {
    if (draft?.target && movingDock === id && layout.destinations(draft.id).includes(draft.target))
      return draft.id === "main" && draft.target !== "floating" ? opposite(draft.target) : draft.target;
    return layout.position(id);
  };
  return { ...layout, drag, renderedPosition, movePanel };
};

export const Workbench = ({
  main,
  titleBar,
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
    drag,
    movePanel,
    renderedPosition,
  } = usePanelArrangement(docks, mode, fullscreen, stacked, placement.moveFreely);
  const draft = drag.move;
  const previewEdge = (id: DockId) => (tabDrop?.pane === id ? tabDrop.edge : undefined);
  const dockPosition = (id: DockId) => previewEdge(id) ?? renderedPosition(id);
  const sidePosition = dockPosition("side");
  const isFloating = sidePosition === "floating";
  const { sideHost, attachedSlot, floatingSlot } = useSidePanelHost(isFloating, Boolean(side));
  const splits = resolveDockSplits((id) => {
    const edge = dockPosition(id);
    const horizontal = edge === "left" || edge === "right";
    const narrow = stacked && horizontal && id !== "activity";
    const tabPreviewEdge = previewEdge(id);
    return {
      ...splitPolicy(id, edge),
      edge: visiblePosition(edge, narrow),
      narrow,
      committedOpen: visible(id) && position(id) !== "floating",
      tabPreviewEdge,
      visible: (visible(id) || Boolean(tabPreviewEdge)) && edge !== "floating",
    };
  });
  const docked = (primary: ReactNode, { id, edge, narrow, ...splitProps }: (typeof splits)[number]) => {
    // Keep the primary subtree mounted when a page adds or removes an optional dock.
    const dock: WorkbenchDock = docks[id] ?? { label: id, content: null };
    let content = docks[id] && drag.wrap(id, dock.label, dock.content);
    if (id === "side") content = <div ref={attachedSlot} style={slotStyle} />;
    const split = (
      <WorkbenchSplit
        boundary={id}
        {...splitProps}
        previewing={Boolean(draft || tabDrop?.edge)}
        label={`Layout for ${dock.label}`}
        handle={`Resize ${dock.label}`}
        position={edge === "left" || edge === "top" ? "before" : "after"}
        orientation={edge === "left" || edge === "right" ? "horizontal" : "vertical"}
        {...splitSize(dock, id, narrow)}
        onEmpty={() => setVisible(id, false)}
        onVisibleChange={(next) => onSplitVisibility(id, next)}
        primary={primary}
        secondary={content}
      />
    );
    return renderDockBoundary ? renderDockBoundary(id, split) : split;
  };
  const width = side?.floatingWidth ?? 448;
  const floatingPreview = placement.panelPreview;
  const committedSidePosition = position("side");
  useLayoutEffect(() => {
    if (committedSidePosition !== "floating") attachedEdge.current = committedSidePosition;
  }, [committedSidePosition]);
  const sidePositions: readonly DockPosition[] = side?.positions ?? defaults.side.positions;
  const canFloat = permitsFloating(side, presented, settings("side"));
  const bubbleLabel = launcherLabel(side, settings("side"), canFloat, visible("side") || Boolean(previewEdge("side")));
  const showBubble = bubbleLabel !== undefined;
  const canClose = (id: DockId) => isCloseable(docks[id], settings(id));
  const openBubble = () => {
    setVisible("side", true);
    setPosition("side", "floating");
    requestAnimationFrame(() =>
      placement.panel.current?.querySelector<HTMLElement>("[data-move-panel]")?.focus({ preventScroll: true }),
    );
  };
  const floating = isFloating && visible("side");
  const previouslyFloating = useRef(false);
  useLayoutEffect(() => {
    if (previouslyFloating.current && showBubble) placement.bubble.current?.focus({ preventScroll: true });
    previouslyFloating.current = floating;
  }, [floating, showBubble, placement.bubble]);
  const attachEdge = resolveAttachEdge(sidePositions, attachedEdge.current, settings("side").movable);
  const attachSide = (edge: Exclude<DockPosition, "floating">) => {
    setPosition("side", edge);
    requestAnimationFrame(() =>
      sideHost?.querySelector<HTMLElement>("[data-move-panel]")?.focus({ preventScroll: true }),
    );
  };
  const reattach = attachEdge ? () => attachSide(attachEdge) : undefined;
  const [menuRegion, setMenuRegion] = useState<WorkbenchRegionId | "bubble">("bubble");
  const actionsFor = (id: WorkbenchRegionId) => {
    const actions = destinations(id)
      .filter((edge) => edge !== "floating")
      .map((edge) => ({
        label: `Dock ${edge}`,
        run: () => movePanel(id, edge),
      }));
    if (id !== "main" && canClose(id)) {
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
        activity: renderedPosition("activity"),
        side: visiblePosition(sidePosition, stacked),
        navigation: visiblePosition(renderedPosition("navigation"), stacked),
        bottom: visiblePosition(dockPosition("bottom"), stacked),
      }}
    >
      <section
        aria-label={label}
        data-core-workbench
        data-panel-dragging={draft?.pointer || undefined}
        ref={drag.root}
        onPointerDownCapture={(event) => {
          const target = ownTarget(event.target, drag.root.current);
          if (!target) return;
          const panel = placement.panel.current;
          if (floating && panel?.contains(target)) {
            if (canFloat && panelDragHandle(target)) placement.drag(event, panel, "panel");
            return;
          }
          drag.pointer(event);
        }}
        onContextMenu={openMenu}
        onKeyDown={(event) => {
          if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) return openMenu(event);
          const target = ownTarget(event.target, drag.root.current);
          if (floating && target?.matches("[data-move-panel=side], [data-floating-panel-header]"))
            placement.keyboard(event);
        }}
        css={[layoutStyle, Boolean(titleBar) && { gridTemplateRows: "auto minmax(0,1fr) auto" }]}
      >
        {titleBar}
        <div data-workbench-dock-layout="" css={{ position: "relative", minWidth: 0, minHeight: 0 }}>
          {splits.reduceRight<ReactNode>(docked, drag.wrap("main", "Main panel", main))}
          {side && (
            <FloatingPanel
              visible={floating}
              label={side.label}
              width={width}
              minWidth={side.minSize ?? defaults.side.minSize}
              maxWidth={side.maxSize}
              resizable={settings("side").resizable !== false && side.resizable !== false}
              showHeader={settings("side").showHeader !== false}
              movable={Boolean(canFloat)}
              onAttach={reattach}
              attachOnResize={{ edges: destinations("side"), attach: attachSide }}
              onClose={canClose("side") ? () => setVisible("side", false) : undefined}
              panelRef={placement.panel}
              contentRef={floatingSlot}
              alignment={floatingPreview?.target ?? placement.alignment}
              origin={placement.origin}
              preview={draft?.point ?? floatingPreview?.point}
              size={floatingSize}
              onResize={setFloatingSize}
              onMove={placement.moveFreely}
            />
          )}
          {bubbleLabel !== undefined && (
            <SidePanelBubble
              placement={placement}
              label={bubbleLabel}
              onMenu={() => setMenuRegion("bubble")}
              onOpen={openBubble}
            />
          )}
        </div>
        {!presented && status}
        {sideHost && side && createPortal(drag.wrap("side", side.label, side.content), sideHost)}
        <FloatingPlacementActions
          placement={placement}
          actions={menuRegion === "bubble" ? [] : actionsFor(menuRegion)}
          floating={menuRegion === "side" && floating}
          bubble={menuRegion === "bubble"}
          onFloat={menuRegion === "side" && canFloat ? () => setPosition("side", "floating") : undefined}
          onAttach={reattach}
        />
        {drag.status}
      </section>
    </DockPositionContext.Provider>
  );
};

const layoutStyle = {
  "--pstdio-workbench-content-background": "transparent",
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
  "&[data-panel-dragging]": { cursor: "grabbing" },
} as const;
