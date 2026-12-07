import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "@pstdio/workbench";
import { hashKey } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";

export const useWebviewConnection = (workbench?: WorkbenchCore, identity?: PlacementIdentity) => {
  const subscribe = (notify: () => void) => {
    if (!workbench || !identity) return () => {};
    const unsubscribeLayout = workbench.layout.store.subscribe(notify);
    const unsubscribePages = workbench.pages.store.subscribe(notify);
    return () => {
      unsubscribeLayout();
      unsubscribePages();
    };
  };
  const getOpen = () => (workbench && identity ? workbench.viewers.getOpenGeneration(identity) : undefined);
  const getRetained = () => (workbench && identity ? workbench.viewers.getDataGeneration(identity) : undefined);
  // The host adapters still need to refresh when an ordinary viewer returns to the layout.
  useSyncExternalStore(subscribe, getOpen, getOpen);
  const retainedGeneration = useSyncExternalStore(subscribe, getRetained, getRetained);
  const placement = identity && hashKey([identity]);
  const [connection, setConnection] = useState({ placement, generation: retainedGeneration, key: 0 });
  const samePlacement = connection.placement === placement;
  const generation = retainedGeneration ?? (samePlacement ? connection.generation : undefined);
  if (samePlacement && connection.generation === generation) return connection;
  const reopened = samePlacement && connection.generation !== undefined;
  const next = { placement, generation, key: connection.key + Number(reopened) };
  setConnection(next);
  return next;
};
