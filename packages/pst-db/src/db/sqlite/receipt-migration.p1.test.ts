import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSyncSpace } from "pst-sync/encryption";
import { createOrderedReceiptIndex } from "pst-sync/relay";
import { seedDocumentHistory } from "../../legacy/services/extension-storage/document-history.fixture";
import { createIndexNodeFiles } from "../../services/extension-storage/index-node-files";
import {
  createOrderedManifestCache,
  orderedIndexBlobDocumentId,
} from "../../services/extension-storage/ordered-receipts-blobs";
import { encodeOrderedJson } from "../../services/extension-storage/ordered-sql";
import { createDb as openLegacy } from "../connection.pglite";
import { acquirePgliteLock } from "../pglite-lock";
import { inventory } from "./backup";
import { upgradeInstalled } from "./installed-upgrade";
import { migrateBackup } from "./migrate-backup";
import { verifyReceiptGraphs } from "./receipt-migration";
import { createDb } from "./remote";
import { initialize } from "./schema";
import { verifyReferences } from "./verify-references";

const owner = { workbenchId: "p", extensionId: "example.records" };
const reference = (id: string) => ({ blobId: id.padEnd(16, "x"), byteLength: 4 });
const root = reference("root");
const published = reference("published");
const child = reference("child");
const bytes = new Uint8Array([0, 1, 2, 3]);
const roots = encodeOrderedJson({ version: 1, root, published, stateId: null });
const storage = { upload: () => "", version: () => "", extensionHash: () => "", relocateRelease: async () => {} };
const folders: string[] = [];
async function folder() {
  const path = await mkdtemp(join(tmpdir(), "receipt-migration-"));
  folders.push(path);
  return path;
}
afterEach(async () => {
  for (const path of folders.splice(0)) await rm(path, { recursive: true, force: true });
});

test("backups require both writer roots and all known edges and lengths, but no log cache", async () => {
  const path = join(await folder(), "pstdio.db");
  const db = new Database(path);
  try {
    initialize(db);
    db.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P','2026-01-02T03:04:05Z','2026-01-02T03:04:05Z')",
    );
    db.run("INSERT INTO owners(project_id,extension_id,joined,receipt_root) VALUES('p','example.records',true,?)", [
      roots,
    ]);
    const files = createIndexNodeFiles(`${path}-index-nodes`);
    const verify = () => verifyReferences(db, path, storage);
    await rejects(verify(), /receipt/i);
    await files.write(owner, "receipts", root.blobId, { bytes, children: [] });
    await rejects(verify(), /receipt/i);
    await files.write(owner, "receipts", published.blobId, { bytes, children: [child] });
    await files.write(owner, "logs", child.blobId, { bytes, children: [] });
    await rejects(verify(), /receipt/i);
    await files.write(owner, "receipts", child.blobId, { bytes, children: null });
    await rejects(verify(), /receipt/i);
    await files.write(owner, "receipts", child.blobId, { bytes: bytes.slice(1), children: [] });
    await rejects(verify(), /receipt/i);
    await files.write(owner, "receipts", child.blobId, { bytes, children: [published] });
    await rejects(verify(), /cycle/i);
    await files.write(owner, "receipts", child.blobId, { bytes, children: [root, root] });
    await rejects(verify(), /edges/i);
    await files.write(owner, "receipts", child.blobId, { bytes, children: [] });
    await files.write(owner, "receipts", root.blobId, { bytes, children: [{ ...child, byteLength: 5 }] });
    await rejects(verify(), /receipt/i);
    await files.write(owner, "receipts", root.blobId, { bytes, children: [child] });
    await files.remove(owner, "logs", [child.blobId]);
    await verify();
  } finally {
    db.close();
  }
});

async function legacy(path: string, rows = [root, published, child, reference("log")]) {
  const source = await openLegacy({ path });
  try {
    await source.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P',now(),now())",
    );
    const {
      rows: [row],
    } = await source.pglite.query<{ id: number }>(
      "INSERT INTO owners(project_id,extension_id,joined,receipt_root) VALUES('p','example.records',true,$1) RETURNING id",
      [roots],
    );
    if (rows.length)
      await seedDocumentHistory(
        source.db,
        rows.map((node) => ({
          owner_id: row!.id,
          document_id: orderedIndexBlobDocumentId(node.blobId),
          state: encodeOrderedJson({
            version: 1,
            bytes: Buffer.from(bytes).toString("base64"),
            children: node === child ? [] : [child],
          }),
        })),
      );
  } finally {
    await source.close();
  }
}

async function transferred(path: string) {
  const files = createIndexNodeFiles(`${path}-index-nodes`);
  expect((await files.list(owner, "receipts")).sort()).toEqual([child.blobId, published.blobId, root.blobId]);
  expect(await files.read(owner, "receipts", root.blobId)).toEqual({ bytes, children: [child] });
  const sqlite = new Database(path, { readonly: true });
  try {
    expect(sqlite.query("SELECT key FROM documents").values()).toEqual([]);
  } finally {
    sqlite.close();
  }
}

function receiptFolder(path: string) {
  return join(
    `${path}-index-nodes`,
    Buffer.from(owner.workbenchId).toString("base64url"),
    Buffer.from(owner.extensionId).toString("base64url"),
    "receipts",
  );
}

test("installed conversion refuses a failed receipt write and retires legacy rows only after a successful transfer", async () => {
  const path = join(await folder(), "pstdio.db");
  await legacy(path);
  const shard = receiptFolder(path);
  await mkdir(shard, { recursive: true });
  const blocked = join(shard, Buffer.from(child.blobId).toString("hex").slice(0, 2));
  await writeFile(blocked, "blocked");
  await rejects(
    createDb({ path }).then((db) => db.close()),
    /ENOTDIR|EEXIST|receipt/i,
  );
  expect((await stat(path)).isDirectory()).toBe(true);
  expect(existsSync(`${path}.before-sqlite`)).toBe(false);
  await rm(blocked);
  const files = createIndexNodeFiles(`${path}-index-nodes`);
  const conflicting = { bytes: new Uint8Array([9, 9, 9, 9]), children: [] };
  await files.write(owner, "receipts", child.blobId, conflicting);
  await rejects(
    createDb({ path }).then((db) => db.close()),
    /conflicting legacy receipt/i,
  );
  expect(await files.read(owner, "receipts", child.blobId)).toEqual(conflicting);
  await files.remove(owner, "receipts", [child.blobId]);
  const upgraded = await createDb({ path });
  await upgraded.close();
  await transferred(path);
}, 60000);

test("a missing file-only receipt blocks backup publication before ready", async () => {
  const home = await folder();
  const backup = join(home, "backup");
  const path = join(backup, "pstdio.db");
  await mkdir(backup);
  await legacy(path, []);
  const files = createIndexNodeFiles(`${path}-index-nodes`);
  await files.write(owner, "receipts", root.blobId, { bytes, children: [] });
  await files.write(owner, "receipts", published.blobId, { bytes, children: [child] });
  const before = await inventory(backup);
  const output = join(home, "upgrade");
  await rejects(migrateBackup("upgrade", backup, output, storage), /receipt/i);
  expect(await inventory(backup)).toEqual(before);
  expect(existsSync(join(output, "ready"))).toBe(false);
}, 60000);

test("backup conversion transfers legacy receipt rows on the clone and leaves the closed backup intact", async () => {
  const home = await folder();
  const backup = join(home, "backup");
  await mkdir(backup);
  await legacy(join(backup, "pstdio.db"));
  const before = await inventory(backup);
  const ready = await migrateBackup("upgrade", backup, join(home, "upgrade"), storage);
  expect(await inventory(backup)).toEqual(before);
  await transferred(join(ready, "pstdio.db"));
  await createIndexNodeFiles(join(ready, "pstdio.db-index-nodes")).remove(owner, "receipts", [child.blobId]);
  const output = join(home, "rollback");
  await rejects(migrateBackup("rollback", ready, output, storage), /receipt/i);
  expect(existsSync(join(output, "ready"))).toBe(false);
}, 60000);

test("an interrupted switch verifies the pending receipt files again and preserves damaged bytes", async () => {
  const path = join(await folder(), "pstdio.db");
  await legacy(path);
  const release = acquirePgliteLock(path);
  const candidate = join(`${path}.before-sqlite`, "candidate");
  try {
    await upgradeInstalled(path, {});
    await rename(path, candidate);
  } finally {
    release();
  }
  const name = Buffer.from(child.blobId).toString("hex");
  const file = join(receiptFolder(path), name.slice(0, 2), name);
  const good = await readFile(file);
  await writeFile(file, "bad");
  await rejects(createDb({ path }).then((db) => db.close()));
  expect(await readFile(file, "utf8")).toBe("bad");
  expect(existsSync(path)).toBe(false);
  expect(existsSync(candidate)).toBe(true);
  await writeFile(file, good);
  const recovered = await createDb({ path });
  await recovered.close();
  await transferred(path);
}, 60000);

test("the 0.46 admission retires the released journal before verifying the new local home", async () => {
  const home = await folder();
  const { createTextLogOwnerFixture } = await import("../log-owner-upgrade.fixture");
  const source = await createTextLogOwnerFixture(home);
  try {
    await source.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P',now(),now())",
    );
    await source.pglite.query(
      "INSERT INTO storage_ordered_owners(workbench_id,extension_id,joined,receipt_root) VALUES('p','example.records',true,$1)",
      [roots],
    );
    await source.pglite.query("INSERT INTO storage_documents VALUES('p','example.records',$1,$2,0,0)", [
      orderedIndexBlobDocumentId(root.blobId),
      encodeOrderedJson({ version: 1, bytes: Buffer.from(bytes).toString("base64"), children: [] }),
    ]);
  } finally {
    await source.close();
  }
  const backup = join(home, "backup");
  await mkdir(backup);
  await rename(source.path, join(backup, "pstdio.db"));
  const before = await inventory(backup);
  const ready = await migrateBackup("upgrade", backup, join(home, "upgrade"), storage);
  expect(await inventory(backup)).toEqual(before);
  const db = new Database(join(ready, "pstdio.db"), { readonly: true });
  try {
    expect(db.query("SELECT name FROM projects").values()).toEqual([["example"]]);
    expect(db.query("SELECT 1 FROM owners WHERE receipt_root IS NOT NULL").values()).toEqual([]);
    expect(db.query("SELECT key FROM documents WHERE key=?").values(orderedIndexBlobDocumentId(root.blobId))).toEqual(
      [],
    );
  } finally {
    db.close();
  }
}, 60000);

test("a second device can migrate a checkpoint with lazily fetched receipt pages", async () => {
  const space = await createSyncSpace({
    projectId: "p",
    spaceOwner: null,
    keys: [{ generation: 1, secret: "A".repeat(43) }],
  });
  const pages = new Map<string, Uint8Array>();
  const blobs = {
    put: async (k: string, v: Uint8Array) => {
      pages.set(k, v);
    },
    get: async (k: string) => pages.get(k)!,
  };
  const checkpoint = await createOrderedReceiptIndex({ space, blobs }).append(
    null,
    Array.from({ length: 20 }, (_, i) => ({
      decision: {
        operationId: `operation-${i}`,
        epoch: "first",
        state: "accepted" as const,
        fingerprint: "a".repeat(64),
      },
      admissionFingerprint: "b".repeat(64),
    })),
  );
  const path = join(await folder(), "pstdio.db");
  const files = createIndexNodeFiles(`${path}-index-nodes`);
  const cache = createOrderedManifestCache(files, owner, "receipts", space, blobs);
  const reader = createOrderedReceiptIndex({ space, blobs: cache.blobs });
  const merged = await reader.merge(checkpoint, null);
  expect(pages.size).toBeGreaterThan(1);
  expect(await files.list(owner, "receipts")).toEqual([checkpoint!.blobId]);
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE owners(project_id,extension_id,receipt_root)");
    db.run("INSERT INTO owners VALUES(?,?,?)", [
      owner.workbenchId,
      owner.extensionId,
      encodeOrderedJson({ version: 1, root: merged, published: checkpoint, stateId: "state" }),
    ]);
    await verifyReceiptGraphs(db, path);
    const saved = await files.read(owner, "receipts", checkpoint!.blobId);
    const edge = saved!.children![0]!;
    await files.write(owner, "receipts", edge.blobId, { bytes, children: [] });
    await rejects(verifyReceiptGraphs(db, path), /receipt/i);
    await files.remove(owner, "receipts", [edge.blobId]);
    await files.write(owner, "receipts", root.blobId, { bytes, children: [edge, child] });
    db.run("UPDATE owners SET receipt_root=?", [
      encodeOrderedJson({ version: 1, root, published: checkpoint, stateId: "state" }),
    ]);
    await rejects(verifyReceiptGraphs(db, path), /receipt/i);
    await files.write(owner, "receipts", child.blobId, { bytes, children: [] });
    await verifyReceiptGraphs(db, path);
  } finally {
    db.close();
  }
});
