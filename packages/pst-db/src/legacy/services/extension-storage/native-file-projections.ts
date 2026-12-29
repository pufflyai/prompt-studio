import { and, eq } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { DbClient } from "../../../db/connection.pglite";
import { file_projections as projections } from "../../../db/schemas/file-projections";
import { assertStorageOwnerAdmitted } from "../../../db/storage-admission";
import { documentFilesFor, trackDocumentFiles } from "../../../services/extension-storage/document-files";
import { ensureNativeSource } from "./native-document-files";
import { storageOwnerKey } from "./storage-owner-key";

interface Address {
  owner: StorageOwner;
  documentKey: string;
  projectionKey?: string;
}
const root = (key = "handler") => JSON.stringify(["native", key]);
const where = (input: Address) =>
  and(
    eq(projections.owner_id, storageOwnerKey(input.owner)),
    eq(projections.root, root(input.projectionKey)),
    eq(projections.path, input.documentKey),
  );

export const createNativeFileProjectionsDBService = (db: DbClient) => {
  return {
    async initialize(input: Address & { state: Uint8Array | null }) {
      assertStorageOwnerAdmitted(db, input.owner);
      await db.transaction(async (tx) => {
        const files = documentFilesFor(tx);
        const [existing] = await tx.select().from(projections).where(where(input));
        if (existing) return;
        const document = await ensureNativeSource(tx, input.owner, input.documentKey);
        trackDocumentFiles(tx, input.owner.workbenchId, document.id);
        const baseline =
          input.state === null ? undefined : await files.put(input.owner.workbenchId, document.id, "copy", input.state);
        await tx
          .insert(projections)
          .values({
            owner_id: document.owner_id,
            root: root(input.projectionKey),
            path: input.documentKey,
            document_id: document.id,
            baseline_sha256: baseline?.sha256,
            baseline_bytes: baseline?.bytes,
          })
          .onConflictDoNothing();
      });
    },
  };
};
