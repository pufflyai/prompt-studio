import type { WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import type { WorkbenchPageRegistryStoreState } from "../../registries/pages/page-registry";
import { pageResourceContextKey } from "../../registries/pages/page-resource-context";

type State = WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>;

export const pageLayoutContext = (state: State) => ({
  projectId: state.projectId,
  modeId: state.activeModeId,
  pageId: state.activePageId,
  resource: state.location?.resource,
});

export const pageContextChanged = (next: State, previous: State) =>
  next.projectId !== previous.projectId ||
  next.activeModeId !== previous.activeModeId ||
  next.activePageId !== previous.activePageId ||
  pageResourceContextKey(next.pages[next.activePageId ?? ""], next.location?.resource) !==
    pageResourceContextKey(previous.pages[previous.activePageId ?? ""], previous.location?.resource);
