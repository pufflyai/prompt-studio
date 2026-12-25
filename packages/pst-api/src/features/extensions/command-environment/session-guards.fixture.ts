import type { EndpointApp } from "../../../test-utils/test-with-app";
import { legacyStorage } from "../../legacy-storage";

// Use the revision the extension observes from the active provider.
export const sessionGuards = async (app: EndpointApp, projectId: string, ownerId: string) => {
  const { deps } = app;
  if (deps.extensionApiMode.storage === "legacy") {
    const { records } = await legacyStorage(deps).open({ owner: { workbenchId: projectId, extensionId: ownerId } });
    const read = async (recordId: string) => ({ recordId, revision: (await records.read(recordId)).revision });
    return {
      async save(recordId: string, enabled: boolean) {
        await records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId, replace: { enabled } }] });
        return read(recordId);
      },
      async remove(recordId: string) {
        await records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId, deleted: true }] });
        return read(recordId);
      },
    };
  }
  const owner = { projectId, ownerId };
  const service = deps.recordsService!;
  await service.registerKinds({ ...owner, kinds: { state: {} } });
  const records = service.forOwner(owner);
  const read = async (id: string) => {
    const row = await records.get(id);
    if (!row) throw new Error("Missing session guard record");
    return { recordId: id, revision: row.at };
  };
  return {
    async save(id: string, enabled: boolean) {
      await records.commit({ operationId: crypto.randomUUID(), edits: [{ id, kind: "state", replace: { enabled } }] });
      return read(id);
    },
    async remove(id: string) {
      // Tombstones have no RecordView. Retry using the last visible observation.
      const previous = await read(id);
      await records.commit({ operationId: crypto.randomUUID(), edits: [{ id, kind: "state", delete: true }] });
      return previous;
    },
  };
};
