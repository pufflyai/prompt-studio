import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, JsonObject } from "@pstdio/sdk/extensions";

const items = ({ records }: ExtensionStorageApi, kind: string, address: (id: string) => string) => ({
  get: async (key: string) => (await records.get(address(key)))?.value.value,
  put: async (key: string, value: JsonObject) => {
    const outcome = await records.commit({
      operationId: records.ids.create(),
      edits: [{ id: address(key), kind, replace: { value } }],
    });
    if (outcome.state === "refused") throw new Error("Cannot seed legacy attempt fixture");
  },
});
export const legacyAttempts = (storage: ExtensionStorageApi, kind = "planner-attempts") =>
  items(storage, kind, (key) => projectCollectionItemId(storage.records.projectId, kind, key));
export const legacySettings = (storage: ExtensionStorageApi) =>
  items(storage, "setting", (key) => projectRecordId(storage.records.projectId, key));
export const legacySupervisor = (storage: ExtensionStorageApi, name: string) =>
  items(storage, "legacy-auto-build", (key) =>
    JSON.stringify(["auto-build-supervisor", "supervisor", "collection", name, key]),
  );
