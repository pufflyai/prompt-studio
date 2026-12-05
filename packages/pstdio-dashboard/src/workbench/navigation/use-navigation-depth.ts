import { useCallback, useSyncExternalStore } from "react";
import type { WorkbenchCore } from "../model";
import { resolveNavigationLevels } from "../model/controllers/page-location/navigation-level";

export const useNavigationDepth = (workbench: WorkbenchCore) => {
  const subscribe = useCallback(
    (notify: () => void) => {
      const pages = workbench.pages.store.subscribe(notify);
      const trees = workbench.navigationTrees.onDidChange(notify);
      return () => {
        pages();
        trees.dispose();
      };
    },
    [workbench],
  );
  const read = () => {
    const pages = workbench.pages.store.getState();
    return resolveNavigationLevels({
      location: pages.location,
      navigationLocation: pages.navigationLocation,
      pages: Object.values(pages.pages),
      navigationTrees: workbench.navigationTrees,
    }).length;
  };
  return useSyncExternalStore(subscribe, read, read);
};
