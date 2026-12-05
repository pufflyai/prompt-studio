import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import { hashKey } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import type { WorkbenchCore } from "../../../workbench/model";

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
  const placement = identity && hashKey([identity]);
  const [connection, setConnection] = useState({ placement, generation, key: 0 });
  if (connection.placement === placement && connection.generation === generation) return connection;

  // A retained page can leave the layout while its frame stays connected.
  // Refresh its adapters on return without tearing down the browsing context.
  const reopened =
    visible && connection.placement === placement && connection.generation !== undefined && generation !== undefined;
  const next = { placement, generation, key: connection.key + Number(reopened) };
  setConnection(next);
  return next;
};
