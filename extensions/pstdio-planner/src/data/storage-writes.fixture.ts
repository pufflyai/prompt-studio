import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";

// Count attempted writes even if the stored value is unchanged.
export const countStorageWrites = (storage: ExtensionStorageApi) => {
  const counter = { writes: 0 };
  const commit = storage.records.commit.bind(storage.records);
  storage.records.commit = (...args) => {
    counter.writes++;
    return commit(...args);
  };
  return { storage, counter };
};
