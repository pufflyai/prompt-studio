import { SESSION_RESOURCE_RETENTION_MS } from "pst-api-contracts";
import type { WorkbenchCore, WorkbenchWidgetPlacement } from "../../model";
import { isRetainedPageContent } from "../../model/controllers/resource-viewers/retained-viewer-source";
import { retainViewPlacements } from "./retained-view-placements";

export interface RetainedViewState {
  placements: WorkbenchWidgetPlacement[];
  expires: ReadonlyMap<string, number>;
}

export const retainRecentViewPlacements = (
  previous: RetainedViewState,
  current: WorkbenchWidgetPlacement[],
  registered: ReadonlySet<string>,
  open: ReadonlySet<string> | undefined,
  now: number,
  workbench?: WorkbenchCore,
) => {
  const expires = new Map<string, number>();
  const currentIds = new Set(current.map((placement) => placement.widgetId));
  const retained = open ? new Set([...open, ...currentIds]) : undefined;
  for (const placement of previous.placements) {
    if (!placement.viewId || !registered.has(placement.viewId)) continue;
    const id = placement.widgetId;
    if (!retained || open?.has(id) || currentIds.has(id)) continue;
    // Closing a preview retires its commands and bridge owner. Reopening needs a fresh view.
    if (placement.tabRetention === "preview") continue;
    if (workbench && isRetainedPageContent(workbench, placement)) {
      retained.add(id);
      continue;
    }
    const deadline = previous.expires.get(id) ?? now + SESSION_RESOURCE_RETENTION_MS;
    if (deadline <= now) continue;
    expires.set(id, deadline);
    retained.add(id);
  }
  const placements = retainViewPlacements(previous.placements, current, registered, retained);
  const unchanged =
    expires.size === previous.expires.size && [...expires].every(([id, at]) => previous.expires.get(id) === at);
  return placements === previous.placements && unchanged ? previous : { placements, expires };
};
