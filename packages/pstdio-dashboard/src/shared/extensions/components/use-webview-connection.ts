import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "@pstdio/workbench";
import { useState, useSyncExternalStore } from "react";

export const useWebviewConnection = (workbench?: WorkbenchCore, identity?: PlacementIdentity, visible = true) => {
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
  const generation = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [connection, setConnection] = useState({ generation, key: 0 });
  if (connection.generation === generation) return connection;

  // A retained page can leave the layout while its frame stays connected.
  // Refresh its adapters on return without tearing down the browsing context.
  const reopened = visible && connection.generation !== undefined && generation !== undefined;
  const next = { generation, key: connection.key + Number(reopened) };
  setConnection(next);
  return next;
};
