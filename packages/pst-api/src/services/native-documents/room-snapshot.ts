import type { NativeDocumentSnapshot, NativeTextTarget } from "pst-api-contracts";
import type { StorageOwner } from "pst-sync";
import { readTextDocumentSeed } from "pst-sync/text";
import * as Y from "yjs";
import type { LegacyStorage } from "../../features/legacy-storage";
import type { createNativeProjectionQueue } from "./projection-queue";
import { NativeDocumentSourceError } from "./source-error";
export interface Room {
  target: NativeTextTarget;
  editable: boolean;
  owner: StorageOwner;
  documentKey: string;
  /** Captured before the source can be deleted; null denotes a workspace file, absent is legacy/unknown. */
  backingRecordId?: string | null;
  generation?: string;
  syncDocument?: string;
  recordField?: boolean;
  /** Room history already integrated durably; received canonical frames are also clean. */
  integratedRevision?: number;
  queue: Promise<unknown>;
  closeWatchers: Set<() => void>;
}
export interface RoomRequest {
  projectId: string;
  roomId: string;
  documentKey?: string;
}

type Snapshot = Omit<NativeDocumentSnapshot, "state" | "sourceState" | "revision"> & {
  state: Uint8Array;
  sourceState?: Uint8Array;
  revision: number;
};

export const createNativeRoomSnapshot = (
  storage: LegacyStorage,
  files: ReturnType<typeof createNativeProjectionQueue>,
) => {
  const snapshot = async (room: Room, roomId: string) => {
    const { state, revision, generation } = await storage
      .openNativeTextDocument({ owner: room.owner, fileId: room.documentKey })
      .snapshot();
    if (generation !== room.generation)
      throw new NativeDocumentSourceError(
        409,
        "source_retired",
        "This local text replica has been retired; its edits remain recoverable",
      );
    const document = new Y.Doc();
    try {
      Y.applyUpdate(document, state);
      const seedId = (await readTextDocumentSeed(document)).id;
      const source = await storage.nativeRooms.read({ owner: room.owner, roomId });
      try {
        const sourceSeedId = (await readTextDocumentSeed(source.document)).id;
        if (sourceSeedId === seedId) {
          // Persist the history sent to this browser before it can anchor its next edit.
          // Received updates retain their existing provenance rather than becoming local intent.
          const received = await storage.nativeRooms.receive({
            owner: room.owner,
            roomId,
            update: Y.encodeStateAsUpdate(document, Y.encodeStateVector(source.document)),
          });
          if (source.revision === room.integratedRevision) room.integratedRevision = received.revision;
        }
        if (room.editable && !room.recordField) void files.request(room).catch(() => {});
        const result: Snapshot = {
          state,
          revision,
          generation,
          seedId,
          sourceSeedId,
          ...(sourceSeedId !== seedId && { sourceState: Y.encodeStateAsUpdate(source.document) }),
        };
        return result;
      } finally {
        source.document.destroy();
      }
    } finally {
      document.destroy();
    }
  };
  return snapshot;
};
