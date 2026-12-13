import type { LayoutModel } from "../../registries/layout/layout-model-types";
import { closeWidgetInLayout } from "../../registries/layout/layout-operations";
import type { WorkbenchLayout } from "../../registries/layout/layout-types";

const transferSources = new WeakMap<LayoutModel, ReadonlySet<string>>();

export const withMainTabTransfers = <Result>(
  layout: LayoutModel,
  sources: readonly string[],
  publish: () => Result,
) => {
  if (!sources.length) return publish();
  const previous = transferSources.get(layout);
  transferSources.set(layout, new Set([...(previous ?? []), ...sources]));
  try {
    return publish();
  } finally {
    if (previous) transferSources.set(layout, previous);
    else transferSources.delete(layout);
  }
};

/** Strip transferred tabs from snapshots without closing the live widgets during publication. */
export const withoutTransferredMainTabs = (model: LayoutModel, snapshot: WorkbenchLayout) => {
  let layout = snapshot;
  for (const id of transferSources.get(model) ?? []) {
    if (layout.regions.main.widgets.some((widget) => widget.widgetId === id))
      layout = closeWidgetInLayout(layout, id)?.layout ?? layout;
  }
  return layout;
};
