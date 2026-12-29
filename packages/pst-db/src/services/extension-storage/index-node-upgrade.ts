import type { StorageOwner } from "pst-sync";
import { type OrderedIndexReference, readOrderedIndexReference } from "pst-sync/relay";
import type { DbClient } from "../../db/client";
import { owners } from "../../db/sqlite/tables";
import { type IndexNodeFiles, sortIndexChildren } from "./index-node-files";
import { readOrderedMarkers } from "./ordered-native-metadata";
import { orderedIndexBlobDocumentId } from "./ordered-receipts-blobs";
import { receiptRoots } from "./ordered-receipts-state";
import { orderedOwnerWhere } from "./ordered-sql";

interface StoredNode {
  version: 1;
  bytes: string;
  children: OrderedIndexReference[] | null;
}

export const legacyNodePrefix = '["ordered-index-blob",';
// Rows hold up to a few hundred KiB of base64; reading a few at a time bounds memory by bytes, not count.
const READ_BATCH = 16;

const readRows = async (db: DbClient, owner: StorageOwner, ids: string[]) => {
  const rows = await readOrderedMarkers<StoredNode | null>(db, owner, ids.map(orderedIndexBlobDocumentId));
  return [...rows].map(([key, { value }]) => ({ id: (JSON.parse(key) as [string, string])[1], node: value }));
};

/**
 * Writes one page of stored nodes as receipt files and returns the ids of their children. A node
 * already moved, or written by sync after an earlier partial run, has no row; its file's edges
 * continue the walk so descendants that only have rows are still copied.
 */
const copyRows = async (db: DbClient, files: IndexNodeFiles, owner: StorageOwner, ids: string[]) => {
  const children: string[] = [];
  const rows = await readRows(db, owner, ids);
  for (const { id, node } of rows) {
    if (node?.version !== 1 || typeof node.bytes !== "string") throw new Error(`Invalid stored index node ${id}`);
    const edges = node.children && sortIndexChildren(node.children.map(readOrderedIndexReference));
    await files.write(owner, "receipts", id, { bytes: Buffer.from(node.bytes, "base64"), children: edges });
    for (const child of edges ?? []) children.push(child.blobId);
  }
  const copied = new Set(rows.map((row) => row.id));
  for (const id of ids.filter((candidate) => !copied.has(candidate)))
    for (const child of (await files.edges(owner, "receipts", id)) ?? []) children.push(child.blobId);
  return children;
};

/**
 * Copies one owner's receipt nodes that its saved roots reach into files before any
 * rows are deleted. Unreachable rows are garbage or a cache of relay data.
 */
export const copyOwnerReceipts = async (db: DbClient, files: IndexNodeFiles, owner: StorageOwner) => {
  const [row] = await db
    .select({ receipt_root: owners.receipt_root })
    .from(owners)
    .where(orderedOwnerWhere(owners, owner));
  const roots = row ? receiptRoots(row.receipt_root) : { root: null, published: null };
  const seen = new Set<string>();
  let pending = [roots.root, roots.published].filter((root) => !!root).map((root) => root!.blobId);
  while (pending.length) {
    const ids = [...new Set(pending.filter((id) => !seen.has(id)))];
    pending = [];
    for (let offset = 0; offset < ids.length; offset += READ_BATCH) {
      const page = ids.slice(offset, offset + READ_BATCH);
      for (const id of page) seen.add(id);
      pending.push(...(await copyRows(db, files, owner, page)));
    }
  }
};
