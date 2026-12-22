import type { WorkbenchLayout } from "@/workbench/public/index";

/** Fold saved Project tabs into Side before the mode removes unavailable regions. */
export const migrateProjectPanelLayout = (layout: WorkbenchLayout, scope?: string) => {
  const { side, secondary } = layout.regions;
  if (!secondary.widgets.length || !scope) return layout;
  if (!/^project\/[^/]+\/mode\/project\//.test(scope) && !/^workbench-mode:\[.*,"project"\]$/.test(scope))
    return layout;

  const selectBottom = secondary.visible && (!side.visible || layout.activeWidgetId === secondary.activeWidgetId);
  const hasPreview = side.widgets.some((widget) => widget.tabRetention === "preview");
  const moved = secondary.widgets.map((widget) =>
    hasPreview && widget.tabRetention === "preview"
      ? { ...widget, pinned: true, tabRetention: "persistent" as const }
      : widget,
  );
  return {
    ...layout,
    regions: {
      ...layout.regions,
      side: {
        ...side,
        visible: side.visible || secondary.visible,
        widgets: [...side.widgets, ...moved],
        activeWidgetId: selectBottom ? secondary.activeWidgetId : (side.activeWidgetId ?? secondary.activeWidgetId),
      },
      secondary: { ...secondary, visible: false, widgets: [], activeWidgetId: undefined },
    },
  };
};
