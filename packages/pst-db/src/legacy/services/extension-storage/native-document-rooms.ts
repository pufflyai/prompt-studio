import { type NativeTextTarget, nativeTextTargetSchema } from "pst-api-contracts";
import type { StorageOwner } from "pst-sync";
import { readTextDocumentSeed } from "pst-sync/text";
import * as Y from "yjs";
import type { DbClient } from "../../../db/connection.pglite";
import { assertStorageOwnerAdmitted } from "../../../db/storage-admission";
import { createDocumentCache } from "../../../services/extension-storage/document-cache";
import { NativeDocumentRoomError } from "../../../services/extension-storage/native-document-errors";
import { insertNativeRoom } from "./native-document-files";
import { orderedRoomMarkerId, saveOrderedMarker } from "./ordered-native-metadata";

const validate = async (document: Y.Doc) => {
  if (document.store.pendingStructs || document.store.pendingDs)
    throw new NativeDocumentRoomError("missing_history", "The editor source is missing causal history");
  return readTextDocumentSeed(document);
};
export const createNativeDocumentRoomsDBService = (db: DbClient) => {
  const cache = createDocumentCache();
  return {
    async create(input: {
      owner: StorageOwner;
      documentKey: string;
      target: NativeTextTarget;
      state: Uint8Array;
      writable?: boolean;
      generation?: string;
    }) {
      assertStorageOwnerAdmitted(db, input.owner);
      const parsed = nativeTextTargetSchema.parse(input.target);
      const normalized = "fileRendererId" in parsed ? { ...parsed, resource: parsed.resource } : parsed;
      const target = input.writable === false ? null : normalized;
      if (!/^[a-f0-9]{64}$/.test(input.documentKey))
        throw new Error("The resolved text source has an invalid document key");
      const document = new Y.Doc();
      try {
        try {
          Y.applyUpdate(document, input.state);
          await validate(document);
        } catch (error) {
          if (error instanceof NativeDocumentRoomError) throw error;
          throw new NativeDocumentRoomError("invalid_frame", "Invalid editor source");
        }
        const id = crypto.randomUUID();
        const ownerId = await db.transaction(async (tx) => {
          const row = await insertNativeRoom(tx, { ...input, id, target, state: Y.encodeStateAsUpdate(document) });
          if (input.generation !== undefined)
            await saveOrderedMarker(tx, input.owner, orderedRoomMarkerId(id), { generation: input.generation });
          return row.owner_id;
        });
        cache.publish(JSON.stringify([ownerId, id]), { document, ownerId, revision: 0 });
        return { id };
      } catch (error) {
        document.destroy();
        throw error;
      }
    },
  };
};
