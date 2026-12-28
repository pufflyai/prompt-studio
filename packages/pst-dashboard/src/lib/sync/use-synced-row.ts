import { useSyncExternalStore } from "react";
import { getRuntimeCollections, type SyncedTable } from "./collections";

// Use the replica's primary key directly. The collection retains row identity
// across unrelated writes so React can skip updates to other projects.
export const useSyncedRow = (table: SyncedTable, id: string | null | undefined) => {
  const owner = getRuntimeCollections();
  const read = () => (id ? owner.getCollection(table).get(id) : undefined);
  return useSyncExternalStore(owner.subscribeCollections, read, read);
};
