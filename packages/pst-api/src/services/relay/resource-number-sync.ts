import { createMemoryDocumentStore, type StorageOwner } from "pstdio-sync";
import type { SyncSpace } from "pstdio-sync/encryption";
import { coreOwnerId, resourceNumbersDocumentId } from "pstdio-sync/records";
import { createDocumentSync, createRecordStreamSync, type DocumentRelay, type SyncFailure } from "pstdio-sync/relay";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";

/** A new stream first imports the old relay source, including when every older device is offline. */
export const createResourceNumberSync = async (input: {
  owner: StorageOwner;
  space: SyncSpace;
  service: ExtensionsRouteDeps["extensionResourceSequencesService"];
  relay: (documentId: string) => DocumentRelay;
  quarantine: (documentId: string) => (failure: SyncFailure) => Promise<void>;
}) => {
  const store = input.service.recordStream(input.owner.workbenchId);
  const documentId = await input.space.documentId(JSON.stringify([coreOwnerId, "record-stream-v2"]));
  const relay = input.relay(documentId);
  const cursor = await store.open();
  const legacyImport = async (frozen: boolean) => {
    const legacyId = await input.space.documentId(JSON.stringify([coreOwnerId, resourceNumbersDocumentId]));
    const source = input.relay(legacyId);
    const head = frozen ? await source.read(Number.MAX_SAFE_INTEGER) : undefined;
    if (head && !head.state && !head.lastSequence) return;
    const legacy = createDocumentSync({
      owner: input.owner,
      space: input.space,
      documentId: legacyId,
      relay: source,
      store: createMemoryDocumentStore(),
      quarantine: input.quarantine(legacyId),
    });
    try {
      const document = await legacy.download();
      try {
        await input.service.importLegacy(input.owner.workbenchId, document);
        if (head) await source.bridge?.complete(head.lastSequence);
      } finally {
        document.destroy();
      }
    } finally {
      legacy.close();
    }
  };
  if (!cursor.joined && !relay.bridge?.upgraded()) {
    const remote = await relay.read(0);
    if (!remote.state && remote.lastSequence === 0) await legacyImport(false);
  }
  const current = createRecordStreamSync({
    space: input.space,
    documentId,
    store,
    relay,
    quarantine: input.quarantine(documentId),
  });
  let verified = false;
  return {
    ...current,
    async synchronize() {
      await current.synchronize();
      if (!verified && relay.bridge?.upgraded()) {
        await legacyImport(true);
        verified = true;
      }
    },
  };
};
