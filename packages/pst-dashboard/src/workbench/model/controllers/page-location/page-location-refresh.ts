import type { WorkbenchPageContentState } from "../../registries/pages/page-registry";

// Metadata hydration refreshes the open page. Only navigation opens resources.
export const refreshOpenPageInstances = (
  current: Readonly<Record<string, WorkbenchPageContentState>>,
  refreshed: Readonly<Record<string, WorkbenchPageContentState>>,
) =>
  Object.fromEntries(
    Object.entries(current).map(([key, content]) => [
      key,
      refreshed[key]?.instanceKey === content.instanceKey ? refreshed[key] : content,
    ]),
  );
