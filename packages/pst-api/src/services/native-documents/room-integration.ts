import type { StorageOwner } from "pst-sync";
import type { LegacyStorage } from "../../features/legacy-storage";

export const integrateNativeRoom = async (
  storage: LegacyStorage,
  owner: StorageOwner,
  roomId: string,
  integratedRevision?: number,
) => {
  const source = await storage.nativeRooms.read({ owner, roomId });
  try {
    // Closing an acknowledged room does not write to a source that has since been removed.
    if (source.revision === integratedRevision) return source.revision;
    await storage
      .openNativeTextDocument({ owner, fileId: source.documentKey })
      .applySource(source.document, { generation: source.generation });
    return source.revision;
  } finally {
    source.document.destroy();
  }
};
