import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "@pstdio/workbench";
import { useSyncExternalStore } from "react";

export const useWebviewViewerGeneration = (workbench?: WorkbenchCore, identity?: PlacementIdentity) => {
  const subscribe = (notify: () => void) => {
    if (!workbench || !identity) return () => {};
    const unsubscribeLayout = workbench.layout.store.subscribe(notify);
    const unsubscribePages = workbench.pages.store.subscribe(notify);
    return () => {
      unsubscribeLayout();
      unsubscribePages();
    };
  };
  const getSnapshot = () => (workbench && identity ? workbench.viewers.getOpenGeneration(identity) : undefined);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};
