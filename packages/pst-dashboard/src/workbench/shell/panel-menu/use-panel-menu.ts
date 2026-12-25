import { useUiScope } from "@pstdio/ui";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import {
  getWorkbenchRenderers,
  isWorkbenchModePanelAvailable,
  type WorkbenchCore,
  type WorkbenchPanelMenuRegion,
  type WorkbenchPanelMenuSide,
  type WorkbenchPanelRegion,
  type WorkbenchRegionSize,
  workbenchPanelMenuRegions,
} from "../../model";
import { resolveWorkbenchActivePanel } from "../shared/use-workbench-active-panel";
import { useWorkbenchActiveModeId } from "../shared/use-workbench-location-resource";
import { usePanelSelection, useWorkbenchStore } from "../shared/use-workbench-store";
import { resolvePanelCollapsible } from "../workbench/workbench-panel-state";
import { useFloatingMenu } from "./floating-menu-context";
import { resolvePanelMenuRegionState } from "./panel-menu-placements";
import { getWorkbenchPanelMenuAttachment } from "./panel-menu-sizing";
import { usePanelMenuContent } from "./use-panel-menu-content";

const PANEL_MENU_SIZE = { defaultPx: 280, minPx: 144, maxPx: 320 };

const panelLabels: Record<WorkbenchPanelRegion, string> = {
  main: "Main",
  secondary: "Secondary",
  side: "Side",
};

const resolveRegionSize = (regionSize: WorkbenchRegionSize | undefined) => ({
  defaultPx: regionSize?.defaultPx ?? PANEL_MENU_SIZE.defaultPx,
  minPx: regionSize?.minPx ?? PANEL_MENU_SIZE.minPx,
  maxPx: regionSize ? regionSize.maxPx : PANEL_MENU_SIZE.maxPx,
});

export const getWorkbenchPanelMenuLabel = (panel: WorkbenchPanelRegion, side: WorkbenchPanelMenuSide) =>
  `${panelLabels[panel]} ${side} menu`;

export interface WorkbenchPanelMenuView {
  region: WorkbenchPanelMenuRegion;
  placementId?: string;
  canAttach?: boolean;
  fileTree?: boolean;
  singlePane?: boolean;
  selectedFile?: boolean;
  side: WorkbenchPanelMenuSide;
  label: string;
  title: string;
  icon: string;
  has: boolean;
  collapsed: boolean;
  collapsible: boolean;
  size: ReturnType<typeof resolveRegionSize>;
  onOpen: () => void;
  onCollapsedChange: (collapsed: boolean) => void;
}

const useWorkbenchPanelMenu = (
  workbench: WorkbenchCore,
  panel: WorkbenchPanelRegion,
  side: WorkbenchPanelMenuSide,
): WorkbenchPanelMenuView => {
  "use no memo";
  const region = workbenchPanelMenuRegions[panel][side];
  const modeId = useWorkbenchActiveModeId(workbench);
  const panelAvailable = isWorkbenchModePanelAvailable(modeId ? workbench.modes.getMode(modeId) : undefined, panel);
  const { activePlacement, widget, hasPlaceholder, owner } = usePanelSelection(workbench, () => {
    const regionState = resolvePanelMenuRegionState(workbench, region);
    const activePlacement =
      regionState.widgets.find((item) => item.widgetId === regionState.activeWidgetId) ?? regionState.widgets[0];
    const owner = activePlacement ? resolveWorkbenchActivePanel(workbench, panel) : undefined;
    return {
      activePlacement,
      widget: activePlacement ? workbench.layout.getWidget(activePlacement.contributionId) : undefined,
      hasPlaceholder: Boolean(workbench.layout.getPlaceholder(region)),
      owner: owner?.resource?.type === "workspace" ? owner : undefined,
    };
  });
  const size = usePanelSelection(workbench, () => resolveRegionSize(workbench.layout.getRegionSize(region)));
  const hasContent = usePanelMenuContent(workbench, activePlacement);
  const collapsible = useWorkbenchStore(workbench.layout.store, () => resolvePanelCollapsible(workbench, region));
  const panelStateKey = activePlacement ? `panel-menu:${activePlacement.widgetId}` : region;
  const preference = useWorkbenchStore(workbench.panelMenuState.store, (state) => state.openByMenuId[panelStateKey]);
  const renderers = getWorkbenchRenderers(workbench);
  // A workspace file viewer depends on its tree for choosing a document.
  const fileTree = Boolean(
    owner?.resource?.type === "workspace" &&
      owner.viewId &&
      renderers.getFileRenderer(owner.viewId)?.documentKey &&
      activePlacement?.viewId &&
      renderers.treeStore.getState().trees[activePlacement.viewId],
  );
  const open = preference ?? fileTree;

  return {
    region,
    placementId: activePlacement?.widgetId,
    fileTree,
    selectedFile: fileTree && Boolean(owner?.resource?.metadata?.workspaceFilePath),
    side,
    label: fileTree && widget ? widget.title : getWorkbenchPanelMenuLabel(panel, side),
    title: widget?.title ?? getWorkbenchPanelMenuLabel(panel, side),
    icon: widget?.icon ?? (side === "left" ? "PanelLeftOpen" : "PanelRightOpen"),
    has: panelAvailable && hasContent && (Boolean(activePlacement) || hasPlaceholder),
    collapsed: !open && collapsible,
    collapsible,
    size,
    onOpen: () => workbench.panelMenuState.setOpen(panelStateKey, true),
    onCollapsedChange: (collapsed) => {
      if (!collapsed || collapsible) workbench.panelMenuState.setOpen(panelStateKey, !collapsed);
    },
  };
};

export const useWorkbenchPanelMenus = (
  workbench: WorkbenchCore,
  panel: WorkbenchPanelRegion,
  onResizeTransition?: (view: WorkbenchPanelMenuView) => void,
) => {
  "use no memo";
  const views = [
    useWorkbenchPanelMenu(workbench, panel, "left"),
    useWorkbenchPanelMenu(workbench, panel, "right"),
    useWorkbenchPanelMenu(workbench, panel, "bottom"),
  ] as const;
  const attachment = useWorkbenchPanelMenuAttachment(workbench, panel, views, onResizeTransition);
  const menu = useFloatingMenu();
  return views.map((view, index) => {
    if (view.fileTree && view.placementId && view.has && !attachment[index]) {
      const choosing = !view.selectedFile || menu.ids.includes(view.placementId);
      return { ...view, singlePane: true, collapsed: !choosing, canAttach: true };
    }
    return { ...view, canAttach: Boolean(attachment[index]) };
  });
};

export const useWorkbenchPanelMenusPresent = (workbench: WorkbenchCore, panel: WorkbenchPanelRegion) => {
  const left = useWorkbenchPanelMenu(workbench, panel, "left");
  const right = useWorkbenchPanelMenu(workbench, panel, "right");
  const bottom = useWorkbenchPanelMenu(workbench, panel, "bottom");
  return left.has || right.has || bottom.has;
};

const useWorkbenchPanelMenuAttachment = (
  workbench: WorkbenchCore,
  panel: WorkbenchPanelRegion,
  views: readonly [WorkbenchPanelMenuView, WorkbenchPanelMenuView, WorkbenchPanelMenuView],
  onResizeTransition?: (view: WorkbenchPanelMenuView) => void,
) => {
  const root = useUiScope()?.root;
  const [left, right, bottom] = views;
  const { has: leftHas, collapsed: leftCollapsed, collapsible: leftCollapsible } = left;
  const { has: rightHas, collapsed: rightCollapsed, collapsible: rightCollapsible } = right;
  const leftMin = left.size.minPx;
  const rightMin = right.size.minPx;
  const bottomMin = bottom.size.minPx;
  const [attachment, setAttachment] = useState(() => [
    ...getWorkbenchPanelMenuAttachment(0, [
      { has: leftHas, open: !leftCollapsed, collapsible: leftCollapsible, minSize: leftMin },
      { has: rightHas, open: !rightCollapsed, collapsible: rightCollapsible, minSize: rightMin },
    ]),
    true,
  ]);

  const lastSize = useRef<{ width: number; height: number } | undefined>(undefined);
  const dismissChangedMenus = useEffectEvent((before: boolean[], after: boolean[]) => {
    views.forEach((view, index) => {
      if (!view.fileTree && (view.has || view.placementId) && view.collapsible && before[index] !== after[index])
        onResizeTransition?.(view);
    });
  });
  const sideMode = useWorkbenchStore(workbench.layout.store, () => workbench.sidePanel.getMode());
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Moving between retained hosts can change visibility without resizing either host.
  useLayoutEffect(() => {
    const elements = [
      ...(root?.current ?? document).querySelectorAll<HTMLElement>(`[data-workbench-panel="${panel}"]`),
    ];
    if (!elements.length) return;

    const menus = [
      { has: leftHas, open: !leftCollapsed, collapsible: leftCollapsible, minSize: leftMin },
      { has: rightHas, open: !rightCollapsed, collapsible: rightCollapsible, minSize: rightMin },
    ];
    const attachmentAt = (width: number, height: number) => [
      ...getWorkbenchPanelMenuAttachment(width, menus),
      width > 580 && height >= bottomMin + 184,
    ];
    const measure = () => {
      const element = elements.find((element) => !element.closest("[inert]") && element.clientWidth > 0);
      if (!element) return;
      const { clientWidth: width, clientHeight: height } = element;
      const next = attachmentAt(width, height);
      const previous = lastSize.current;
      lastSize.current = { width, height };
      // Compare the same menus at both sizes so switching tabs or moving a menu isn't treated as a resize.
      if (onResizeTransition && previous && (previous.width !== width || previous.height !== height))
        dismissChangedMenus(attachmentAt(previous.width, previous.height), next);
      // Split motion reports a width every frame; menus only change at attachment thresholds.
      setAttachment((previous) => (previous.every((value, index) => value === next[index]) ? previous : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of elements) observer.observe(element);
    return () => observer.disconnect();
  }, [
    sideMode,
    fullscreen,
    panel,
    root,
    leftHas,
    leftCollapsed,
    leftCollapsible,
    leftMin,
    rightHas,
    rightCollapsed,
    rightCollapsible,
    rightMin,
    bottomMin,
  ]);

  return attachment;
};
