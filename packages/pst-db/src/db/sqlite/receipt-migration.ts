import type { Database } from "bun:sqlite";
import type { StorageOwner } from "pst-sync";
import type { OrderedIndexReference } from "pst-sync/relay";
import { blobReferenceFanout } from "pst-sync-contracts";
import {
  createIndexNodeFiles,
  type IndexNodeFiles,
  sortIndexChildren,
} from "../../services/extension-storage/index-node-files";
import { copyOwnerReceipts, legacyNodePrefix } from "../../services/extension-storage/index-node-upgrade";
import { receiptRoots } from "../../services/extension-storage/ordered-receipts-state";
import { attachFiles } from "../attach-files";
import { client } from "./driver";
import { execute } from "./requests";

type Identity = { project_id: string; extension_id: string };
type Owner = Identity & { receipt_root: Uint8Array };
const ownerOf = (row: Identity): StorageOwner => ({ workbenchId: row.project_id, extensionId: row.extension_id });

async function verifiedChildren(
  files: IndexNodeFiles,
  owner: StorageOwner,
  { blobId, byteLength }: OrderedIndexReference,
  remote: boolean,
) {
  const saved = await files.read(owner, "receipts", blobId);
  if (remote && (!saved || (saved.children === null && saved.bytes.byteLength === byteLength))) return [];
  if (!saved?.children || saved.bytes.byteLength !== byteLength) throw Error("Incomplete local receipt graph");
  if (
    saved.children.length > blobReferenceFanout ||
    new Set(saved.children.map((child) => child.blobId)).size !== saved.children.length
  )
    throw Error("Invalid receipt edges");
  return saved.children;
}

// Visit the published checkpoint first. A second device reads its root but downloads
// descendants lazily. The local writer may share those pages, while its own branches
// must be complete. Check every available page and every claimed ciphertext extent.
async function verifyOwner(files: IndexNodeFiles, row: Owner) {
  const owner = ownerOf(row);
  const { root, published, stateId } = receiptRoots(row.receipt_root);
  const lengths = new Map<string, number>();
  const visiting = new Set<string>();
  const pending: Array<{ node: OrderedIndexReference; publishedPage?: boolean; finish?: boolean }> = [];
  if (root) pending.push({ node: root });
  if (published) pending.push({ node: published, publishedPage: stateId !== null });
  while (pending.length) {
    const { node, publishedPage, finish } = pending.pop()!;
    const { blobId, byteLength } = node;
    if (finish) {
      visiting.delete(blobId);
      lengths.set(blobId, byteLength);
      continue;
    }
    if (visiting.has(blobId)) throw Error("Cycle in receipt graph");
    const length = lengths.get(blobId);
    if (length !== undefined) {
      if (length !== byteLength) throw Error("Inconsistent receipt extent");
      continue;
    }
    const children = await verifiedChildren(
      files,
      owner,
      node,
      !!publishedPage && blobId !== published?.blobId && blobId !== root?.blobId,
    );
    visiting.add(blobId);
    pending.push({ node, finish: true });
    for (const child of children) pending.push({ node: child, publishedPage });
  }
}

export async function verifyReceiptGraphs(db: Database, path: string) {
  const files = createIndexNodeFiles(`${path}-index-nodes`, { preserveDamaged: true });
  const owners = db.query<Owner, []>(
    "SELECT project_id,extension_id,receipt_root FROM owners WHERE receipt_root IS NOT NULL",
  );
  for (const row of owners.iterate()) await verifyOwner(files, row);
}

// A previous attempt can have saved some immutable nodes already. A stale
// row must not replace a different file next to the retained PGlite home.
function transferFiles(path: string): IndexNodeFiles {
  const files = createIndexNodeFiles(`${path}-index-nodes`, { preserveDamaged: true });
  return {
    ...files,
    async write(owner, kind, id, node) {
      const current = await files.read(owner, kind, id);
      if (current) {
        if (
          !Buffer.from(current.bytes).equals(node.bytes) ||
          (current.children &&
            node.children &&
            JSON.stringify(sortIndexChildren(current.children)) !== JSON.stringify(node.children))
        )
          throw Error("Conflicting legacy receipt node");
        if (current.children || !node.children) return;
      }
      await files.write(owner, kind, id, node);
    },
  };
}

// The candidate is unpublished. Leave all source rows intact on failure and
// retire only reserved legacy rows in SQLite once receipt replay is possible.
export async function migrateReceiptGraphs(db: Database, path: string) {
  const legacy = db
    .query<Identity, [string]>(`SELECT project_id,extension_id FROM owners
    WHERE receipt_root IS NOT NULL AND id IN (SELECT owner_id FROM documents WHERE instr(key,?)=1)`)
    .all(legacyNodePrefix);
  if (legacy.length) {
    const reader = client({ local: db, send: (request) => execute(db, request) });
    attachFiles(reader.db, path);
    const files = transferFiles(path);
    for (const row of legacy) await copyOwnerReceipts(reader.db, files, ownerOf(row));
  }
  await verifyReceiptGraphs(db, path);
  db.run("DELETE FROM documents WHERE instr(key,?)=1", [legacyNodePrefix]);
}
