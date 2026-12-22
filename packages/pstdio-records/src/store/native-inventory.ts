import { Database } from "bun:sqlite";
import { captureNativeStoreReferences } from "../native/reachability";
import { nativeMetadataInventoryPage } from "./native-metadata";

/** Read an existing open or closed file without taking a writer lease or migrating it. */
export const readNativeStoreReferences = (path: string) => {
  const database = new Database(path, { readonly: true });
  try {
    return database.transaction(() =>
      captureNativeStoreReferences({
        nativeMetadataInventoryPage: (type, after) => nativeMetadataInventoryPage(database, type, after),
      }),
    )();
  } finally {
    database.close();
  }
};
