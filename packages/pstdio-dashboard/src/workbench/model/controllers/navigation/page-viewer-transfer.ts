import type { WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import { resolvePageContent } from "../../registries/pages/page-content";
import type { WorkbenchPageRegistryStoreState } from "../../registries/pages/page-registry";

type PageState = WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>;
type Transfer = { source: WorkbenchWidgetPlacement; destination: WorkbenchWidgetPlacement };

export const retainPageViewer = (previous: PageState, next: PageState, transfers: Transfer[]) => {
  if (previous.projectId !== next.projectId || previous.activePageId !== next.activePageId) return;
  const main = next.pages[next.activePageId ?? ""]?.main;
  if (
    main?.kind !== "view" ||
    main.presentation !== "page" ||
    main.cardinality !== "one" ||
    !main.reuseViewForResources
  )
    return;
  const source = resolvePageContent(previous);
  const destination = resolvePageContent(next);
  if (
    !source?.resource ||
    !destination?.resource ||
    source.widgetId === destination.widgetId ||
    transfers.some(
      (transfer) =>
        transfer.source.widgetId === source.widgetId || transfer.destination.widgetId === destination.widgetId,
    )
  )
    return;
  // Each resource keeps its identity so a viewer moved into another panel can keep its lease.
  return { source, destination };
};
