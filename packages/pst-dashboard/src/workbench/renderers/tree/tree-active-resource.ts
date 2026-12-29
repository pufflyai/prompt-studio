import type { ResourceRef, WorkbenchLayout } from "../../model";

export const resolveTreeActiveResource = (layout: WorkbenchLayout, primary: ResourceRef | undefined) => {
  const { widgets, activeWidgetId } = layout.regions.overlay;
  return (widgets.find((entry) => entry.widgetId === activeWidgetId) ?? widgets[0])?.resource ?? primary;
};
