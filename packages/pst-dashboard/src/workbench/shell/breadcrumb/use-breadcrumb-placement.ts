import type { WorkbenchCore } from "../../model";
import { resolvePageContent } from "../../model/registries/pages/page-content";
import { usePlacementTab } from "../shared/use-placement-tab";
import { useWorkbenchStore } from "../shared/use-workbench-store";

export const useBreadcrumbPlacement = (workbench: WorkbenchCore) => {
  const state = useWorkbenchStore(workbench.pages.store, (state) => state);
  const content = resolvePageContent(state);
  const snapshot = usePlacementTab(content, workbench);
  const showsResource = Boolean(content && state.pages[state.activePageId ?? ""]?.resource);
  return { content, snapshot, resourcePresentation: showsResource ? snapshot : {} };
};
