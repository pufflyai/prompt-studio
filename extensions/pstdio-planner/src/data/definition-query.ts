import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, JsonObject } from "@pstdio/sdk/extensions";
import type { StoredStatus, StoredTag } from "./types";

export const STATUSES_COLLECTION = "ticket-statuses";
export const TAGS_COLLECTION = "ticket-tags";
type Kind = typeof STATUSES_COLLECTION | typeof TAGS_COLLECTION;
type Definition = StoredStatus | StoredTag;

export const definitionEdit = (storage: ExtensionStorageApi, kind: Kind, definition: Definition) => ({
  kind,
  id: projectCollectionItemId(storage.records.projectId, kind, definition.id),
  replace: { value: JSON.parse(JSON.stringify(definition)) as JsonObject },
});

const definitions = <T extends Definition>(storage: ExtensionStorageApi, kind: Kind) => {
  const { records } = storage;
  const address = (id: string) => projectCollectionItemId(records.projectId, kind, id);
  const list = async () => {
    const items: T[] = [];
    let after: string | undefined;
    do {
      const page = await records.query({ kind, limit: 100, after });
      for (const row of page.rows) items.push(row.value.value as unknown as T);
      after = page.next ?? undefined;
      // View schemas are bounded. Never silently omit a property from a filter.
      if (items.length > 500 || (after && items.length === 500))
        throw new Error("Planner supports at most 500 property definitions in one schema");
    } while (after);
    return items;
  };
  const save = async (edit: ReturnType<typeof definitionEdit> | { kind: Kind; id: string; delete: true }) => {
    const result = await records.commit({ operationId: records.ids.create(), edits: [edit] });
    if (result.state === "refused") throw new Error("Could not save the Planner property definition");
  };
  return {
    list,
    get: async (id: string) => (await records.get(address(id)))?.value.value as unknown as T | undefined,
    put: async (id: string, definition: T) => {
      if (id !== definition.id) throw new Error("Planner property identity mismatch");
      await save(definitionEdit(storage, kind, definition));
    },
    delete: (id: string) => save({ id: address(id), kind, delete: true }),
  };
};

export const statusesCollection = (storage: ExtensionStorageApi) =>
  definitions<StoredStatus>(storage, STATUSES_COLLECTION);
export const tagsCollection = (storage: ExtensionStorageApi) => definitions<StoredTag>(storage, TAGS_COLLECTION);
export const readStatusDefinitions = (storage: ExtensionStorageApi) => statusesCollection(storage).list();
export const readTagDefinitions = (storage: ExtensionStorageApi) => tagsCollection(storage).list();
export const indexedStatuses = readStatusDefinitions;
export const indexedTags = readTagDefinitions;
