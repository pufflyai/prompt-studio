import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compactOrderedTombstones } from "../../services/extension-storage/compact-tombstones";
import { createDocumentStorageDBService } from "../../services/extension-storage/document-storage";
import { populateExtensionStorageFixture } from "../../services/extension-storage/extension-storage.fixture";
import { purgeOrderedTombstones } from "../../services/extension-storage/purge-tombstones";
import { createAssets } from "../../services/extension-storage/record-stream-relay.fixture";
import { retainedPageKey } from "../../services/extension-storage/retained-page-format";
import { createDb } from "./remote";
import { verifyReferences } from "./verify-references";

test.each([
  "purged",
  "compact",
])("a %s local tombstone still needs its asset for undelete, while joined history may fetch it", async (state) => {
  const root = await mkdtemp(join(tmpdir(), "purged-assets-"));
  const path = join(root, "pstdio.db");
  const sha256 = createHash("sha256").update("data").digest("hex");
  const value = {
    note: state === "compact" ? "x".repeat(9000) : "small",
  };
  const asset = { sha256, mediaType: "text/plain", byteLength: 4 };
  const assets = createAssets();
  assets.files.set(sha256, new TextEncoder().encode("data"));
  try {
    const f = await populateExtensionStorageFixture(await createDb({ path }));
    const owner = { workbenchId: f.projectAId, extensionId: "ext.example" };
    const service = createDocumentStorageDBService(f.db);
    try {
      const records = service.open({ owner, assets: assets.store }).records;
      await records.commit({ operationId: "seed", edits: [{ recordId: "card", replace: value, asset }] });
      await records.commit({ operationId: "delete", edits: [{ recordId: "card", deleted: true }] });
      expect(await compactOrderedTombstones(f.db, owner)).toBe(1);
      if (state === "purged")
        expect((await purgeOrderedTombstones(f.db, owner, new Date(Date.now() + 31 * 86_400_000))).removed).toBe(1);
    } finally {
      await service.flushStatistics();
      await f.svc.flushStatistics();
      await f.close();
    }
    const db = new Database(path);
    try {
      expect(db.query("SELECT record_id FROM records WHERE record_id='card'").values()).toEqual(
        state === "purged" ? [] : [["card"]],
      );
      const verify = () =>
        verifyReferences(db, path, {
          version: (_, actual, digest) => {
            expect(actual).toEqual(owner);
            expect(digest).toBe(sha256);
            return join(root, digest);
          },
        });
      await rejects(verify(), /ENOENT/);
      db.run("UPDATE owners SET joined=true");
      await verify();
      db.run("UPDATE owners SET joined=false,epoch='cloud-epoch'");
      await verify();
      db.run("UPDATE owners SET epoch='local:test'");
      await writeFile(join(root, sha256), "oops");
      await rejects(verify(), /asset content mismatch/i);
      await writeFile(join(root, sha256), "data");
      await verify();
      if (state === "compact") {
        const key = retainedPageKey("tombstones", "");
        db.run("UPDATE documents SET key='held' WHERE key=?", [key]);
        await rejects(verify(), /Missing retained record/);
        db.run("UPDATE documents SET key=? WHERE key='held'", [key]);
      }
    } finally {
      db.close(true);
    }
    const reopened = await createDb({ path });
    const restored = createDocumentStorageDBService(reopened.db);
    try {
      const records = restored.open({ owner }).records;
      await records.commit({ operationId: "restore", edits: [{ recordId: "card", deleted: false }] });
      expect(await records.read("card")).toMatchObject({ value, asset });
    } finally {
      await restored.flushStatistics();
      await reopened.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
