import { isDeepStrictEqual } from "node:util";
import type { Transaction } from "@electric-sql/pglite";
import { isEmptyDocument } from "pst-sync";
import {
  nativeAssetBaseline,
  type OrderedRecord,
  openOrderedText,
  orderedBody,
  parseJsonPointer,
} from "pst-sync/records";
import { readTextDocumentSeed } from "pst-sync/text";
import * as Y from "yjs";
import { loadFileDocument, readFileDocumentState } from "../services/extension-storage/document-file-persistence";
import type { documentFilesFor } from "../services/extension-storage/document-files";
import { nativeDocumentId, roomDocumentId } from "../services/extension-storage/document-kind";
import {
  type OrderedFieldMarker,
  orderedFieldMarkerId,
  orderedRoomMarkerId,
} from "../services/extension-storage/ordered-native-metadata";
import { decodeOrderedJson } from "../services/extension-storage/ordered-sql";
import type { documents } from "./schemas/documents";

type Files = ReturnType<typeof documentFilesFor>;
type Row = typeof documents.$inferSelect;
const standalone = `d.kind IN ('shared','local') AND d.key LIKE '["native-markdown",%'
  AND NOT EXISTS (SELECT 1 FROM documents m WHERE m.owner_id=d.owner_id
    AND m.key='["ordered-native-field",' || substr(d.key,length('["native-markdown",')+1))`;

export const legacyDocumentGroups = async (tx: Transaction, projectId: string) => {
  const result = await tx.query<{ ownerId: number; count: number }>(
    `
    SELECT d.owner_id AS "ownerId",count(*)::int AS count FROM documents d JOIN owners o ON o.id=d.owner_id
    WHERE o.project_id=$1 AND ${standalone} GROUP BY d.owner_id ORDER BY d.owner_id`,
    [projectId],
  );
  return result.rows;
};

const identity = (key: string, encode: (id: string) => string) => {
  const id = JSON.parse(key)?.[1];
  if (typeof id !== "string" || !id || encode(id) !== key) throw new Error("Invalid legacy native document identity");
  return id;
};
const seed = async (document: Y.Doc) => {
  if (document.store.pendingStructs || document.store.pendingDs || document.share.has("t"))
    throw new Error("Incomplete legacy editor history");
  return (await readTextDocumentSeed(document)).id;
};

const lookup = async (tx: Transaction, ownerId: number, key: string) => {
  const { rows } = await tx.query<Row>("SELECT * FROM documents WHERE owner_id=$1 AND key=$2", [ownerId, key]);
  return rows[0];
};
export const readMarker = async <T>(tx: Transaction, files: Files, projectId: string, ownerId: number, key: string) => {
  const row = await lookup(tx, ownerId, key);
  if (!row) return;
  if (row.kind !== "local") throw new Error("Invalid legacy native marker");
  return decodeOrderedJson<T>(await readFileDocumentState(files, projectId, row));
};

const foldRooms = async (
  tx: Transaction,
  files: Files,
  projectId: string,
  row: Row,
  document: Y.Doc,
  generation?: string,
) => {
  let expected = isEmptyDocument(document) ? undefined : await seed(document);
  const rooms = await tx.query<Row>("SELECT * FROM documents WHERE owner_id=$1 AND room_of=$2 ORDER BY id", [
    row.owner_id,
    row.id,
  ]);
  for (const room of rooms.rows) {
    const roomId = identity(room.key, roomDocumentId);
    const marker = await readMarker<{ generation: string }>(
      tx,
      files,
      projectId,
      row.owner_id,
      orderedRoomMarkerId(roomId),
    );
    if (marker?.generation !== generation) throw new Error("Unresolved legacy editor history generation");
    const { document: edit } = await loadFileDocument(files, projectId, room);
    try {
      const original = await seed(edit);
      if (expected !== undefined && original !== expected) throw new Error("Unrelated legacy editor history");
      expected = original;
      Y.applyUpdate(document, Y.encodeStateAsUpdate(edit));
    } finally {
      edit.destroy();
    }
  }
  if (!expected || (await seed(document)) !== expected) throw new Error("Missing legacy editor history");
};

// Always fold in memory. Both the original and the restartable clone keep their
// immutable files and committed heads until the entire home has been verified.
const folded = async (tx: Transaction, files: Files, projectId: string, row: Row) => {
  const id = identity(row.key, nativeDocumentId);
  const { document } = await loadFileDocument(files, projectId, row);
  try {
    await foldRooms(tx, files, projectId, row, document);
    return {
      id,
      generation: await seed(document),
      target: row.target,
      text: document.getText("content").toString(),
      state: Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64"),
    };
  } finally {
    document.destroy();
  }
};

export async function* legacyDocumentPages(tx: Transaction, files: Files, projectId: string, ownerId: number) {
  await tx.query(
    `DECLARE legacy_documents NO SCROLL CURSOR FOR
    SELECT d.* FROM documents d JOIN owners o ON o.id=d.owner_id
    WHERE o.project_id=$1 AND d.owner_id=$2 AND ${standalone} ORDER BY d.key`,
    [projectId, ownerId],
  );
  for (;;) {
    const { rows } = await tx.query<Row>("FETCH FORWARD 1000 FROM legacy_documents");
    // Process a single graph at a time even when the descriptor page contains large files.
    for (const row of rows) yield await folded(tx, files, projectId, row);
    if (rows.length < 1000) break;
  }
  await tx.exec("CLOSE legacy_documents");
}

const legacySources = async (record: OrderedRecord) => {
  const body = orderedBody(record);
  const sources = Object.entries(body.nativeSources);
  const binding = sources[0];
  if (binding && "asset" in binding[1]) {
    const [key, source] = binding;
    if (
      sources.length !== 1 ||
      !record.recordId.startsWith('["artifact-file",') ||
      source.lifetime !== record.lifetime ||
      !isDeepStrictEqual(body.asset, source.asset)
    )
      throw new Error("Unverified legacy artifact binding");
    const baseline = new Y.Doc();
    try {
      Y.applyUpdate(baseline, await nativeAssetBaseline(source));
      return { artifact: { key, generation: await seed(baseline) }, sources: [] };
    } finally {
      baseline.destroy();
    }
  }
  return { artifact: undefined, sources };
};

// Released ordered bindings already own their complete editor history. A local
// native-markdown descriptor may still exist solely to parent private rooms.
export const legacyFields = async (
  tx: Transaction,
  files: Files,
  projectId: string,
  ownerId: number,
  record: OrderedRecord,
) => {
  const fields: string[] = [];
  const edits: Record<string, string> = {};
  const { artifact, sources } = await legacySources(record);
  for (const [key, source] of sources) {
    if (!("field" in source) || source.lifetime !== record.lifetime || fields.includes(source.field))
      throw new Error("Unsupported legacy native source");
    const marker = await readMarker<OrderedFieldMarker>(tx, files, projectId, ownerId, orderedFieldMarkerId(key));
    if (
      !marker ||
      marker.recordId !== record.recordId ||
      marker.field !== source.field ||
      marker.lifetime !== record.lifetime
    )
      throw new Error("Legacy native binding mismatch");
    const saved = record.texts?.[`/value${source.field}`];
    if (!saved || saved.pending.length) throw new Error("Missing legacy native field history");
    fields.push(source.field);
    const path = ["value", ...parseJsonPointer(source.field)];
    const { document } = await openOrderedText(record.recordId, record.lifetime, path, record.value, saved);
    try {
      if ((await seed(document)) !== saved.seed) throw new Error("Legacy native seed mismatch");
      const row = await lookup(tx, ownerId, nativeDocumentId(key));
      if (!row) continue;
      const parent = await loadFileDocument(files, projectId, row);
      try {
        if (!isEmptyDocument(parent.document)) throw new Error("Unresolved second native source");
      } finally {
        parent.document.destroy();
      }
      let changed = false;
      document.on("update", () => {
        changed = true;
      });
      await foldRooms(tx, files, projectId, row, document, marker.generation);
      if (changed) edits[source.field] = Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64");
    } finally {
      document.destroy();
    }
  }
  return { fields, edits, artifact };
};
