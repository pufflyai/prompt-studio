import { and, eq, inArray } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { DbClient } from "../../db/client";
import { documents } from "../../db/sqlite/tables/documents";
import { readFileDocumentHead } from "./document-file-persistence";
import { documentFilesFor } from "./document-files";
import { storageOwnerKey } from "./storage-owner-key";

type Transaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];
export const resourceDocumentId = (recordId: string) => JSON.stringify(["resource", recordId]);

export const loadResourceDocuments = async (tx: Transaction, owner: StorageOwner, ids: string[]) => {
  const rows = await tx
    .select()
    .from(documents)
    .where(and(eq(documents.owner_id, storageOwnerKey(owner)), inArray(documents.key, ids)));
  const files = documentFilesFor(tx);
  const sources = new Map<
    string,
    { revision: number; folded_revision: number; state: Uint8Array; states: Uint8Array[] }
  >();
  let updates = 0;
  let bytes = 0;
  for (const row of rows) {
    const head = await readFileDocumentHead(files, owner.workbenchId, row);
    const state = await files.read(owner.workbenchId, row.id, "state", head.snapshot);
    const states = [state];
    for (const update of head.updates) states.push(await files.read(owner.workbenchId, row.id, "update", update));
    updates += head.updates.length;
    bytes += states.reduce((sum, value) => sum + value.length, 0);
    sources.set(row.key, { revision: row.revision, folded_revision: row.folded_revision, state, states });
  }
  return { sources, loaded: { documents: rows.length, updates, bytes } };
};
